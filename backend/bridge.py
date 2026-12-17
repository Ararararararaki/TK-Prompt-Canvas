"""DSH host bridge transport (adapted from TK Dataset Studio, MIT).

The DSH host exposes this optional transport through a plugin, mounted at
`/tk-annotate/*` on its local port.

This module only talks to loopback, never creates a session, never writes the
DSH home directory, and returns text only. Secrets stay in the host.
"""
import json, time
from contextlib import contextmanager
from urllib.parse import urlencode, urlsplit
from model_errors import REFUSAL, refusal

LOOPBACK = ('localhost', '127.0.0.1', '::1')


def endpoint(value):
    value = str(value or '').strip().rstrip('/')
    p = urlsplit(value)
    if p.scheme != 'http' or p.hostname not in LOOPBACK or p.port is None or p.username or p.password or p.query or p.fragment:
        raise ValueError('DSH 桥接地址必须是本机 http 地址（含端口，不带凭据、查询或片段）')
    return value


def _headers(token):
    headers = {'Accept': 'application/json'}
    if token:
        headers['x-tk-token'] = token
    return headers


@contextmanager
def _client():
    import httpx
    # Loopback only: never use the environment proxy for the local bridge.
    try:
        with httpx.Client(proxy=None, trust_env=False, timeout=httpx.Timeout(180, connect=5), follow_redirects=False) as client:
            yield client
    except httpx.ConnectError:
        raise ValueError('DSH 宿主桥接未运行或端口不可用。') from None
    except httpx.TimeoutException:
        raise ValueError('DSH 宿主桥接响应超时。') from None


def _http_error(status):
    return ValueError({
        400: 'DSH 桥接拒绝了请求；请检查提供商、模型与图片',
        401: 'DSH 桥接 token 不匹配',
        403: 'DSH 桥接只接受本机请求',
        404: 'DSH 桥接端点不存在；请确认插件已加载',
        503: 'DSH 桥接暂不可用（HTTP 503），可稍后重试。',
    }.get(status, f'DSH 桥接请求失败 HTTP {status}'))


def _agent_ready(client, base, token):
    r = client.get(base + '/tk-annotate/agent', headers=_headers(token))
    if r.status_code in (404, 503):
        return False
    if r.status_code != 200:
        raise _http_error(r.status_code)
    try:
        return r.json().get('conversationStorage') == 'memory'
    except (ValueError, AttributeError):
        return False


def status(url, token=''):
    base = endpoint(url)
    with _client() as client:
        r = client.get(base + '/tk-annotate/status', headers=_headers(token))
        if r.status_code != 200:
            raise _http_error(r.status_code)
        data = r.json()
        agent_ready = data.get('service') == 'tk-annotate-bridge' and _agent_ready(client, base, token)
    if data.get('service') != 'tk-annotate-bridge':
        raise ValueError('该端口不是提示词桥接服务')
    providers = [
        {'id': p if isinstance(p, str) else str(p.get('id', '')), 'name': p if isinstance(p, str) else str(p.get('name') or p.get('id', ''))}
        for p in data.get('providers') or []
    ]
    return {
        'url': base,
        'version': str(data.get('version') or ''),
        'providers': [p for p in providers if p['id']],
        'tokenRequired': bool(data.get('tokenRequired')),
        'agentReady': agent_ready,
    }


def models(url, provider, token=''):
    base = endpoint(url)
    if not provider:
        raise ValueError('请选择提供商')
    with _client() as client:
        r = client.get(base + '/tk-annotate/models?' + urlencode({'provider': provider}), headers=_headers(token))
        if r.status_code != 200:
            raise _http_error(r.status_code)
        data = r.json()
    rows = []
    for m in data.get('models') or []:
        if not isinstance(m, dict) or not m.get('id'):
            continue
        rows.append({
            'id': str(m['id']),
            'name': str(m.get('name') or m['id']),
            'reasoning': [x if isinstance(x, str) else str(x['id'])
                          for x in (m.get('reasoning') or [])
                          if isinstance(x, str) or (isinstance(x, dict) and x.get('id'))],
        })
    return {'provider': provider, 'models': rows}


def annotate(url, args):
    """One image-bearing model call through the host bridge. Returns text only."""
    base = endpoint(url)
    provider = str(args.get('provider') or '').strip()
    model = str(args.get('model') or '').strip()
    prompt = str(args.get('prompt') or '')
    images = args.get('images') or []
    if not provider:
        raise ValueError('请选择提供商')
    if not model:
        raise ValueError('模型 ID 不能为空')
    if not prompt.strip():
        raise ValueError('提示词不能为空')
    if not isinstance(images, list) or not images:
        raise ValueError('桥接请求必须包含一张来源图')
    payload = {
        'provider': provider,
        'model': model,
        'prompt': prompt,
        'images': [
            {
                'mediaType': str(i.get('mediaType') or 'image/jpeg'),
                'data': str(i.get('data') or ''),
                'name': str(i.get('name') or 'source.jpg'),
            }
            for i in images
            if isinstance(i, dict) and i.get('data')
        ],
        'maxTokens': max(1024, min(16384, int(args.get('maxTokens') or 4096))),
    }
    if not payload['images']:
        raise ValueError('桥接请求必须包含一张来源图')
    if args.get('system'):
        payload['system'] = str(args['system'])
    effort = args.get('reasoningEffort')
    if effort and effort != 'default':
        # DSH validates effort before generation. Never retry a model call.
        try:
            catalog = models(base, provider, args.get('token') or '')['models']
        except (ValueError, OSError):
            catalog = []
        if any(m['id'] == model and effort in m['reasoning'] for m in catalog):
            payload['reasoningEffort'] = effort
    agent = args.get('mode') == 'agent'
    if agent:
        payload['mode'] = 'agent'
    route = '/tk-annotate/agent' if agent else '/tk-annotate/run'
    started = time.monotonic()
    parts, done, size = [], False, 0
    with _client() as client:
        with client.stream('POST', base + route, json=payload, headers={**_headers(args.get('token') or ''), 'Content-Type': 'application/json', 'Accept': 'text/event-stream'}) as r:
            if agent and r.status_code == 404:
                raise ValueError('DSH 未加载 TK 临时 Agent 组件。可在反推设置中选择其他连接。')
            if r.status_code != 200:
                raise _http_error(r.status_code)
            for line in r.iter_lines():
                line = line.strip()
                if not line.startswith('data:'):
                    continue
                body = line[5:].strip()
                if not body or body == '[DONE]':
                    continue
                try:
                    frame = json.loads(body)
                except json.JSONDecodeError:
                    continue
                if frame.get('error'):
                    reason = str(frame['error'])[:200]
                    if reason == 'DSH Agent 模型调用失败（SERVER）':
                        reason = 'DSH 上游模型服务调用失败（SERVER），可稍后重试。'
                    raise ValueError('桥接返回错误：' + reason)
                delta = frame.get('delta')
                if isinstance(delta, str) and delta:
                    size += len(delta)
                    if size > 2_000_000:
                        raise ValueError('模型响应过大')
                    parts.append(delta)
                if frame.get('done'):
                    if agent and frame.get('mode') != 'agent':
                        raise ValueError('DSH 未确认 Agent 模式')
                    done = True
    text = ''.join(parts)
    keep = args.get('preserveBody') is True and text.strip()
    if agent and not done and not keep:
        raise ValueError('DSH Agent 未返回完整正文；未保存')
    if not keep and refusal({}, text):
        raise ValueError(REFUSAL)
    if not text.strip():
        raise ValueError('桥接没有返回正文；可以先重试一次，仍为空再换模型')
    # 结束帧丢了但正文已经收到时照旧返回：能救的部分比一份被丢掉的结果有用。
    return {
        'text': text,
        'finish': 'stop' if done else 'stream-ended',
        'provider': provider,
        'model': model,
        'transport': 'bridge',
        'elapsed': round(time.monotonic() - started, 3),
    }
