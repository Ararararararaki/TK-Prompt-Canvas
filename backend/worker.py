"""Canvas-owned JSON-lines worker. Secrets stay on stdin and never in output/logs.
WD14 inference and read-only static connections reuse reviewed MIT implementation.
Cancellation terminates this process, releasing ONNX / active HTTP allocations.
"""
import json,sys,time
from urllib.parse import urlsplit
from uuid import uuid4
import bridge
import connections
import graph_skills
from model_errors import FILTERED, REFUSAL, provider_error, refusal
import tagger

def body_text(value):
    if isinstance(value, str):
        return value
    if isinstance(value, list):
        return ''.join(part['text'] for part in value
                       if isinstance(part, dict) and part.get('type') in ('text', 'output_text')
                       and isinstance(part.get('text'), str))
    return ''


def supports_reasoning(connection):
    model=connection['model'].lower()
    url=urlsplit(connection['base_url'])
    deepseek=model=='deepseek-flash' or model=='deepseek-v4' or model.startswith(('deepseek-v4.', 'deepseek-v4-'))
    supported=url.hostname=='api.deepseek.com' or connection['provider']=='opencode-go' or (
        url.hostname=='opencode.ai' and url.path in ('/zen/go/v1','/inference/go/openai/v1'))
    return deepseek and supported


def advertised_vision(row):
    architecture = row.get('architecture')
    media = row.get('modalities')
    inputs = (
        architecture.get('input_modalities') if isinstance(architecture, dict) else None,
        media.get('input') if isinstance(media, dict) else None,
    )
    for modalities in inputs:
        if isinstance(modalities, list):
            kinds = [kind.strip().lower() for kind in modalities
                     if isinstance(kind, str) and kind.strip()]
            if kinds:
                return any(kind == 'image' or kind.startswith('image/') for kind in kinds)
    return None


def list_api_models(client, connection, headers):
    with client.stream('GET', connection['base_url']+'/models', headers=headers) as response:
        if response.status_code != 200:
            raise ValueError(f'读取模型列表失败（HTTP {response.status_code}）；也可手动填写模型 ID')
        content = bytearray()
        for chunk in response.iter_bytes():
            if len(content) + len(chunk) > 8*1024*1024:
                raise ValueError('模型列表超过大小限制；可手动填写模型 ID')
            content.extend(chunk)
    try:
        document = json.loads(content)
    except ValueError:
        raise ValueError('接口未返回有效模型列表；可手动填写模型 ID') from None
    rows = document.get('data') if isinstance(document, dict) else None
    if not isinstance(rows, list):
        raise ValueError('接口未返回有效模型列表；可手动填写模型 ID')
    models = {}
    for row in rows[:3000]:
        model_id = row.get('id') if isinstance(row, dict) else None
        if not isinstance(model_id, str) or not model_id.strip() or len(model_id.encode('utf-8', errors='replace')) > 500:
            continue
        vision = advertised_vision(row)
        if model_id not in models or vision is not None:
            models[model_id] = vision
    return {
        'provider': connection['provider'],
        'models': list(models),
        'capabilities': [{'id': model_id, 'vision': vision}
                         for model_id, vision in models.items() if vision is not None],
    }


# CN gateway capability fallback (workbuddy2api upstream/effort_catalog.go).
def buddy_efforts(model):
    return {
        'cn:deepseek-v4-flash': ['low','high','max'],
        'cn:deepseek-v4.1-flash': ['low','high','max'],
        'cn:deepseek-v4-pro': ['low','high','xhigh'],
        'cn:glm-5.3': ['low','high','max'],
        'cn:glm-5.3-flash': ['low','high','max'],
        'cn:glm-5.2': ['high','xhigh'],
        'cn:hy4-preview': ['high'],
        'cn:kimi-k3-1': ['medium'],
    }.get(model, [])


def catalog():
    import httpx
    result = connections.catalog()
    for provider in result['providers']:
        if provider['id'] != 'workbuddy':
            continue
        if urlsplit(provider['url']).hostname in ('127.0.0.1','localhost','::1'):
            try:
                c = connections.resolve({'source':'dsh','provider':'workbuddy'})
                if c['base_url'] != provider['url']:
                    continue
                with httpx.Client(trust_env=False,timeout=3) as client:
                    ids = list_api_models(client,c,{'Authorization':'Bearer '+c['key']})['models']
                if ids:
                    provider['models'] = [{'id':i,'name':i} for i in ids]
                    provider['live'] = True
            except (ValueError,httpx.HTTPError,OSError):
                pass  # Offline: retain the static DSH list.
        for m in provider['models']:
            m['reasoning'] = buddy_efforts(m['id'])
    return result


class EmptyLength(ValueError):
    pass


def token_info(usage, finish):
    parts = ['达到上限，已保留正文'] if finish == 'length' else []
    if isinstance(usage, dict):
        details = usage.get('completion_tokens_details') or {}
        thought = details.get('reasoning_tokens', usage.get('reasoning_tokens')) if isinstance(details, dict) else None
        total = usage.get('completion_tokens')
        if isinstance(usage.get('prompt_tokens'), int):
            parts.append(f"输入 {usage['prompt_tokens']}")
        if isinstance(thought, int):
            parts.append(f"思考 {thought}")
        if isinstance(total, int):
            parts.append(f"正文 {total-thought}" if isinstance(thought, int) and total >= thought else f"输出 {total}")
    return ' · '.join(parts)


def llm(options,messages=None,max_tokens=16384,allow_empty=False,preserve_body=False):
    budget = max(1024,min(65536,int(max_tokens)))
    try:
        return request_llm(options,messages,budget,allow_empty,preserve_body)
    except EmptyLength:
        if not options.get('retryEmptyLength') or budget >= 65536:
            raise
    larger = min(65536, budget * 2)
    try:
        result = request_llm(options,messages,larger,allow_empty,preserve_body)
    except ValueError as exc:
        raise ValueError(f'已重试一次（{larger} Token） · {exc}') from None
    info = result.get('tokenInfo')
    result['tokenInfo'] = f'已重试至 {larger}' + (f' · 本次 {info}' if info else '')
    return result


def request_llm(options,messages,max_tokens,allow_empty,preserve_body):
    import httpx
    c=connections.resolve(options)
    proxy=None if urlsplit(c['base_url']).hostname in ('localhost','127.0.0.1','::1') else 'http://127.0.0.1:7890'
    headers={'Authorization':'Bearer '+c['key']} if c['key'] else {}
    if c['session_header']:
        headers[c['session_header']] = uuid4().hex
    started=time.monotonic()
    try:
        with httpx.Client(proxy=proxy,trust_env=False,timeout=httpx.Timeout(180,connect=15),follow_redirects=False) as client:
            if messages is None:
                return list_api_models(client, c, headers)
            if not c['model']: raise ValueError('模型 ID 不能为空')
            payload={'model':c['model'],'messages':messages,'stream':False,'max_tokens':max_tokens}
            if c['provider']=='workbuddy':
                effort=options.get('reasoningEffort')
                if effort=='off':
                    payload['thinking']={'type':'disabled'}
                elif effort in buddy_efforts(c['model']):
                    payload.update(thinking={'type':'enabled'},reasoning_effort=effort)
            elif supports_reasoning(c) and options.get('reasoningEffort')=='off':
                payload['thinking']={'type':'disabled'}
            elif supports_reasoning(c) and options.get('reasoningEffort','low') in ('low','medium','high'):
                payload['reasoning_effort']=options.get('reasoningEffort','low')
            with client.stream('POST',c['base_url']+'/chat/completions',headers=headers,json=payload) as r:
                if r.status_code!=200:
                    raw = next(r.iter_bytes(8192), b'')
                    try: error = json.loads(raw).get('error')
                    except (ValueError, AttributeError): error = None
                    if isinstance(error, dict) and error.get('type') == 'MissingSessionID':
                        raise ValueError('该 API 要求会话标识。请检查「API 会话标识」设置。')
                    raise ValueError(provider_error(error, r.status_code, c.get('model')))
                if 'text/event-stream' in r.headers.get('content-type',''):
                    parts=[];finish=None;size=0;refused=False;usage=None
                    for line in r.iter_lines():
                        if not line.startswith('data:'):continue
                        line=line[5:].strip()
                        if not line or line=='[DONE]':continue
                        d=json.loads(line)
                        usage=d.get("usage") or usage
                        if d.get('error'):raise ValueError(provider_error(d['error'], model=c.get('model')))
                        for choice in d.get('choices',[]):
                            if choice.get('index',0)!=0:continue
                            delta=choice.get('delta',{})
                            refused = refused or refusal(delta)
                            part=body_text(delta.get('content'));size+=len(part)
                            if size>2_000_000:raise ValueError('模型响应过大')
                            parts.append(part);finish=choice.get('finish_reason') or finish
                    text=''.join(parts)
                else:
                    raw=b''
                    for chunk in r.iter_bytes():
                        raw+=chunk
                        if len(raw)>8*1024*1024:raise ValueError('模型响应过大')
                    document=json.loads(raw)
                    usage=document.get("usage")
                    if document.get('error'):raise ValueError(provider_error(document['error'], model=c.get('model')))
                    choice=(document.get('choices') or [{}])[0];message=choice.get('message',{})
                    refused = refusal(message)
                    text=body_text(message.get('content'));finish=choice.get('finish_reason')
                if not (preserve_body and text.strip()):
                    if finish=='content_filter':raise ValueError(FILTERED)
                    if refused or refusal({}, text):raise ValueError(REFUSAL)
                if not text.strip():
                    if finish in ('tool_calls','function_call'):raise ValueError('模型请求调用工具，未返回可用的提示词')
                    if not allow_empty:
                        if finish=='length':
                            info = token_info(usage, None)
                            raise EmptyLength(f'达到输出上限（请求 {max_tokens} Token 上限），未返回正文。' + (info + '。' if info else '') + '请调整上限或思考强度。')
                        raise ValueError('模型未返回正文，请重试或在反推设置里选择可看图的模型')
                # finish 不是 stop 多半是 max_tokens 截断：正文照旧返回，由上层的 salvage 截断补齐，
                # 只把 finish 一起回传让上层记一条提示——丢掉整份输出才是真正的浪费。
                return {'text':text,'finish':finish,'tokenInfo':token_info(usage,finish),'provider':c['provider'],'model':c['model'],'elapsed':round(time.monotonic()-started,3)}
    except httpx.TimeoutException:raise ValueError('模型 API 请求超时，可重试。') from None
    except httpx.HTTPError:raise ValueError('模型 API 网络连接失败，请检查连接后重试。') from None

def main():
    sys.stdout.reconfigure(encoding='utf-8');sys.stdin.reconfigure(encoding='utf-8');cache={}
    for line in sys.stdin:
        request={}
        try:
            request=json.loads(line);op=request['op'];a=request.get('args',{});start=time.monotonic()
            if op=='models':result=tagger.models(a.get('directories',[]))
            elif op=='providers':
                import onnxruntime as ort
                result=ort.get_available_providers()
            elif op=='wd14':result=tagger.infer(a['path'],a['options'],cache);result['elapsed']=round(time.monotonic()-start,3)
            elif op=='catalog':result=catalog()
            elif op=='graph-skills':result=graph_skills.catalog(a.get('directories',[]))
            elif op=='graph-skill-instructions':result=graph_skills.instructions(a.get('directories',[]),a['id'],a['format'])
            elif op=='bridge-health':result=connections.bridge_part(a.get('url'))
            elif op=='connection-test':
                if a.get('transport')=='bridge':result={'provider':a.get('provider',''),'models':[m['id'] for m in bridge.models(a.get('bridgeUrl'),a.get('provider'),a.get('token',''))['models']]}
                else:result=llm(a)
            elif op=='chat':result=llm(a['connection'],a['messages'],a.get('maxTokens',16384),a.get('allowEmpty') is True, a.get('preserveBody') is True)
            elif op=='bridge-status':result=bridge.status(a.get('url'),a.get('token',''))
            elif op=='bridge-models':result=bridge.models(a.get('url'),a.get('provider'),a.get('token',''))
            elif op=='bridge-annotate':result=bridge.annotate(a.get('url'),a)
            else:raise ValueError('未知操作')
            print(json.dumps({'id':request['id'],'result':result},ensure_ascii=False),flush=True)
        except Exception as e:
            # Do not echo HTTP payloads, endpoint bodies, secrets or arbitrary exception repr.
            message=str(e) if isinstance(e,ValueError) else '推理或配置读取失败（'+type(e).__name__+'）'
            print(json.dumps({'id':request.get('id'),'error':message},ensure_ascii=False),flush=True)
if __name__=='__main__': main()
