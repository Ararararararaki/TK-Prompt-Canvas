"""Report confirmed failures while keeping provider payloads private."""
import re

REFUSAL = '模型拒绝了本次请求。'
FILTERED = '服务方标记本次请求为内容过滤（content_filter）。'


def refusal(message, text=''):
    blocks = message.get('content')
    if message.get('refusal') or (isinstance(blocks, list) and any(
        isinstance(block, dict) and block.get('type') == 'refusal' for block in blocks
    )):
        return True
    return bool(re.match(
        r"^(?:(?:i(?:['’]m| am) sorry|sorry)[,.!\s]*(?:but\s+)?)?"
        r"i (?:can['’]t|cannot|won['’]t|am unable to)\s+(?:assist|help|provide|describe|analy[sz]e|comply|process|generate)\b"
        r"|^(?:抱歉|对不起)[，,。\s]*(?:但)?我(?:无法|不能|不会)(?:提供|描述|协助|分析|生成|处理|帮助|完成)",
        text.strip(), re.I,
    ))


def _safe_model_label(model=None):
    raw = str(model or '').strip()
    if not raw or len(raw) > 80 or '://' in raw or 'sk-' in raw.lower():
        return ''
    return re.sub(r'[^A-Za-z0-9._:/-]', '', raw)


def provider_error(error=None, status=None, model=None):
    error = error if isinstance(error, dict) else {}
    codes = {str(error.get(field, '')).lower() for field in ('type', 'code')}
    message = str(error.get('message') or '').lower()
    model_label = _safe_model_label(model)
    model_hint = f'「{model_label}」' if model_label else ''
    status_note = f'（HTTP {status}）' if status else ''
    if codes & {'refusal', 'model_refusal'}:
        return REFUSAL
    if codes & {'content_filter', 'content_policy_violation', 'safety_filter'}:
        return FILTERED
    if 'acp-proxy failure:' in message and 'circuit open' in message:
        probe = re.search(r'next probe\s*\+(\d{1,5})s', message)
        wait = f'约 {probe[1]} 秒后可重试。' if probe else '稍后可重试。'
        return '上游代理暂时熔断（HTTP 503）。' + wait
    if status in (401, 403) or codes & {'authentication_error', 'invalid_api_key', 'unauthorized', 'permission_error'}:
        return f'API 鉴权失败{status_note}，请检查「连接设置」中的密钥或账号登录状态。'
    if status == 402 or codes & {'insufficient_quota', 'billing_not_active'}:
        return f'API 账户余额或额度不足{status_note}，请检查对应服务额度。'
    if codes & {'context_length_exceeded'} or any(
        hint in message for hint in ('context length', 'maximum context', 'too many tokens', 'token limit')
    ):
        return f'请求内容超出模型上下文长度限制{status_note}，请精简卡片或提示词后重试。'
    if any(
        hint in message for hint in ('image_url', 'vision', 'multimodal', 'image input')
    ) and any(
        hint in message for hint in ('not support', 'unsupported', 'does not support', 'cannot', 'unable', 'invalid')
    ):
        target = f'模型{model_hint}' if model_hint else '当前模型'
        return f'{target}不支持图片输入{status_note}，请改用标注“支持图片”的模型。'
    if codes & {'model_not_found'} or status == 404 or (
        'model' in message and any(
            hint in message for hint in (
                'not included', "isn't included", 'not found', 'does not exist',
                'unknown model', 'invalid model', 'not supported', 'unsupported model',
            )
        )
    ):
        target = f'模型{model_hint}' if model_hint else '当前所选模型'
        return f'当前连接不包含或不支持{target}{status_note}，请将“本节点模型”改为“跟随连接默认”或切换可用模型。'
    if status == 429 or codes & {'rate_limit_exceeded', 'rate_limit_error'}:
        return '模型服务请求过于频繁（HTTP 429），请稍后重试。'
    if status in (502, 503, 504):
        return f'上游模型服务暂不可用（HTTP {status}），请稍后重试。'
    return f'API 请求失败（HTTP {status}）。' if status else '模型服务返回生成错误。'
