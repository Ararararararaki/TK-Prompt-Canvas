"""Run from project root with runtime/python.exe -B scripts/verify-output-limit.py."""
import json
import sys
from unittest.mock import patch
import httpx

sys.path.insert(0, "backend")
import worker

connection = dict(provider="opencode-go", base_url="https://opencode.ai/zen/go/v1",
                  model="deepseek-v4.1-flash", key="", session_header=None)
requests = []
responses = []
client = httpx.Client

def reply(request):
    requests.append(json.loads(request.content))
    text, finish = responses.pop(0)
    return httpx.Response(200, json={
        "choices": [{"message": {"content": text}, "finish_reason": finish}],
        "usage": {"prompt_tokens": 80, "completion_tokens": 100,
                  "completion_tokens_details": {"reasoning_tokens": 70}}})

def call(enabled, answers, effort="off", **kw):
    requests.clear()
    responses[:] = answers
    return worker.llm(dict(reasoningEffort=effort, retryEmptyLength=enabled),
                      [{"role":"user","content":"test"}], preserve_body=True, **kw)

empty = ("", "length")
with patch.object(worker.connections, "resolve", return_value=connection), patch.object(
    httpx, "Client", lambda **kw: client(transport=httpx.MockTransport(reply), trust_env=False)
):
    for enabled, budget, count in [(False,16384,1),(True,16384,2),(True,65536,1)]:
        try:
            call(enabled, [empty,empty], max_tokens=budget)
            raise AssertionError("expected length error")
        except ValueError as exc:
            assert "达到输出上限" in str(exc)
        assert len(requests)==count
    result=call(True,[empty,("answer","stop")])
    assert [r["max_tokens"] for r in requests]==[16384,32768]
    assert all(r["thinking"]=={"type":"disabled"} and "reasoning_effort" not in r for r in requests)
    assert "正文 30" in result["tokenInfo"] and "思考 70" in result["tokenInfo"]
    for finish in ["length","stop","content_filter"]:
        result=call(True,[("partial",finish)],"low",max_tokens=8192)
        assert result["text"]=="partial" and len(requests)==1
        assert requests[0]["max_tokens"]==8192 and requests[0]["reasoning_effort"]=="low"
    print("PASS direct request budget, off/low, retry limits, partial text and token usage")
