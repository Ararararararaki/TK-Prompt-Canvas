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


def provider_error(error=None, status=None):
    error = error if isinstance(error, dict) else {}
    codes = {str(error.get(field, '')).lower() for field in ('type', 'code')}
    message = str(error.get('message') or '').lower()
    if codes & {'refusal', 'model_refusal'}:
        return REFUSAL
    if codes & {'content_filter', 'content_policy_violation', 'safety_filter'}:
        return FILTERED
    if 'acp-proxy failure:' in message and 'circuit open' in message:
        probe = re.search(r'next probe\s*\+(\d{1,5})s', message)
        wait = f'约 {probe[1]} 秒后可重试。' if probe else '稍后可重试。'
        return '上游代理暂时熔断（HTTP 503）。' + wait
    if status == 429 or codes & {'rate_limit_exceeded', 'rate_limit_error'}:
        return '模型服务请求过于频繁（HTTP 429），请稍后重试。'
    if status in (502, 503, 504):
        return f'上游模型服务暂不可用（HTTP {status}），请稍后重试。'
    return f'API 请求失败（HTTP {status}）。' if status else '模型服务返回生成错误。'
