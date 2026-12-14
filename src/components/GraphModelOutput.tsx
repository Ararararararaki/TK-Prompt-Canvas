import { boundCaption } from "../../shared/person-binding";
import { useState } from "react";
import type { GraphModelFailure } from "../../shared/prompt-graph";

export default function GraphModelOutput({ failure, adopt }: { failure: GraphModelFailure; adopt?: (text:string)=>boolean }) {
  const [selected, setSelected] = useState(failure.attempts.length - 1);
  const [status, setStatus] = useState("");
  const attempt = failure.attempts[selected];
  return (
    <div className="graph-model-output">
      <p className="hint">已保留之前的回复。采用正文会更新当前结果，不调用模型，可撤销。</p>
      <small className="hint">上次处理记录 · {failure.message}</small>
      <div className="graph-inline">
        {failure.attempts.length > 1 && (
          <select
            aria-label="选择返回"
            value={selected}
            onChange={(event) => {
              setSelected(Number(event.currentTarget.value));
              setStatus("");
            }}
          >
            {failure.attempts.map((_, index) => (
              <option key={index} value={index}>
                {index === 0 ? "首次返回" : "重试返回"}
              </option>
            ))}
          </select>
        )}
        {adopt && <button type="button" className="graph-button graph-primary" onClick={()=>{
          if (!adopt(boundCaption(attempt.text))) setStatus("当前输入不可用或结果已锁定，可复制原文");
        }}>采用正文</button>}
        <button type="button" className="graph-button" onClick={async () => {
          try {
            await window.desktop.copyText(attempt.text);
            setStatus("已复制原文");
          } catch {
            setStatus("复制失败，可选中文字手动复制");
          }
        }}>
          复制原文
        </button>
        {status && <span className="hint" role="status">{status}</span>}
      </div>
      {attempt.message !== failure.message && <p className="hint">{attempt.message}</p>}
      {attempt.truncated && <p className="hint">原文过长，此处保留开头 16,384 个字符。</p>}
      <textarea aria-label="模型原文" value={attempt.text} readOnly spellCheck={false} />
    </div>
  );
}
