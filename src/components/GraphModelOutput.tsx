import { useState } from "react";
import type { GraphModelFailure } from "../../shared/prompt-graph";

export default function GraphModelOutput({ failure }: { failure: GraphModelFailure }) {
  const [selected, setSelected] = useState(failure.attempts.length - 1);
  const [status, setStatus] = useState("");
  const attempt = failure.attempts[selected];
  return (
    <div className="graph-model-output">
      <p className="graph-error">{failure.message}</p>
      <p className="hint">此处保留模型的未校验原文，供查看和复制。</p>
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
