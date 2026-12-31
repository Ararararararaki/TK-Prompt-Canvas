import {applyAgentBatch} from "../agent/bridge"
import { useEffect, useState } from "react";
import {
  Bot,
  Play,
  Square,
  Copy,
  Check,
  X,
  LoaderCircle,
  ArrowRight,
} from "lucide-react";
import type { AgentPlan, AgentStatus } from "../../shared/agent";
import { revision } from "../../shared/scene/commands";
import { useStore } from "../core/store";
import { Dialog } from "./Controls";
import AgentPolicyPanel from "./AgentPolicy";
export default function AgentStudio({
  onClose,
  initialId = "",
}: {
  onClose: () => void;
  initialId?: string;
}) {
  const p = useStore((s) => s.project),
    [status, setStatus] = useState<AgentStatus | null>(null),
    [plans, setPlans] = useState<AgentPlan[]>([]),
    [chosen, setChosen] = useState(initialId),
    [task, setTask] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    let alive = true;
    const poll = async () => {
      try {
        const [s, ps] = await Promise.all([
          window.desktop.agentStatus(),
          window.desktop.agentPlans(),
        ]);
        if (alive) {
          setStatus(s);
          setPlans(ps);
        }
      } catch (e) {
        if (alive) setError(String(e));
      }
    };
    void poll();
    const timer = setInterval(poll, 1000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);
  const plan =
      plans.find((v) => v.id === chosen) ||
      plans.find((v) => v.revision.startsWith(p.id + ":")),
    stale = !!plan && plan.revision !== revision(p);
  const apply = () =>
    void run(async () => {
      if (!plan) return;
      const before = useStore.getState().project,
        reviewed = await window.desktop.agentReview(plan.id, before);
      const s = useStore.getState();
      if (reviewed.revision !== revision(s.project))
        throw Error("画布已变化，请重新生成计划");
      if (!applyAgentBatch(reviewed.commands,reviewed.focus)) return;
      await window.desktop.agentDecide(
        plan.id,
        "applied",
        revision(useStore.getState().project),
      );
      setPlans(await window.desktop.agentPlans());
      s.notify("Agent 计划已应用，可一次撤销");
    });
  return (
    <Dialog title="Agent 计划与审核" onClose={onClose}>
      <div className="agent-studio" data-testid="agent-studio">
        <aside className="ai-config">
          <Bot size={25} strokeWidth={1.2} />
          <h3>让 Agent 理解当前画布</h3>
          <p className="hint">
            读取对象、图层、裁切和
            Entity；使用同一套场景命令提出修改。每份计划都保留差异与审核记录。
          </p>
          <label>
            编辑指令
            <textarea
              aria-label="Agent 编辑指令"
              rows={5}
              placeholder="例如：把已选对象水平等距排列，保留人物描述。"
              value={task}
              onChange={(e) => setTask(e.target.value)}
            />
          </label>
          <button
            className="primary"
            disabled={busy || !task.trim()}
            onClick={() =>
              void run(async () => {
                const s = useStore.getState();
                await window.desktop.agentPublish(s.project, s.selection);
                const result = await window.desktop.agentNatural(task);
                setPlans(await window.desktop.agentPlans());
                setChosen(result.id);
              })
            }
          >
            {busy ? (
              <LoaderCircle className="spin" size={14} />
            ) : (
              <Bot size={14} />
            )}
            生成编辑计划
          </button>
          <p className="hint">
            使用 AI 描述助手中保存的 LLM
            连接。只发送本次场景文本，不发送本地文件路径。
          </p>
          <div className="agent-connection">
            <h4>本地 Agent API</h4>
            <span className={status?.running ? "agent-online" : "hint"}>
              {status?.running ? status.url : "尚未启动"}
            </span>
            <div className="ai-actions">
              <button
                disabled={busy}
                onClick={() =>
                  void run(async () =>
                    setStatus(
                      await (status?.running
                        ? window.desktop.agentStop()
                        : window.desktop.agentStart()),
                    ),
                  )
                }
              >
                {status?.running ? <Square size={12} /> : <Play size={12} />}{" "}
                {status?.running ? "停止" : "启动 API"}
              </button>
              <button
                disabled={!status?.running}
                onClick={() =>
                  void run(async () => {
                    await window.desktop.agentCopyConnection();
                    useStore.getState().notify("连接地址和本次令牌已复制");
                  })
                }
              >
                <Copy size={13} />
                复制连接
              </button>
            </div>
            <code>
              GET /v1/capabilities
              <br />
              GET /v1/scene
              <br />
              POST /v1/execute
              <br />
              POST /v1/snapshot
              <br />
              GET /v1/audit
            </code>
            <p className="hint">
              仅监听 127.0.0.1，Bearer 鉴权。API
              提交的计划会出现在右侧，应用由你确认。
            </p>
          </div>
          <AgentPolicyPanel
            policy={status?.policy ?? null}
            online={!!status?.running}
            onChange={(patch) =>
              run(async () => {
                await window.desktop.agentSetPolicy(patch);
                setStatus(await window.desktop.agentStatus());
              })
            }
          />
          {error && (
            <div className="ai-message error" role="alert">
              {error}
            </div>
          )}
        </aside>
        <section className="agent-review">
          <header>
            <span className="eyebrow">SCENE COMMAND REVIEW</span>
            <h3>审阅修改计划</h3>
          </header>
          <div className="agent-plan-picker">
            {plans
              .filter((v) => v.revision.startsWith(p.id + ":"))
              .map((v) => (
                <button
                  className={plan?.id === v.id ? "active" : ""}
                  key={v.id}
                  onClick={() => setChosen(v.id)}
                >
                  <span>{v.summary}</span>
                  <small>
                    {
                      {
                        pending: "待审核",
                        applied: "已应用",
                        rejected: "已拒绝",
                      }[v.status]
                    }{" "}
                    · {new Date(v.created).toLocaleTimeString()}
                  </small>
                </button>
              ))}
          </div>
          {!plan ? (
            <div className="ai-empty">
              <Bot size={36} />
              <h3>先查看变化，再决定应用</h3>
              <p>输入编辑指令，或从本地 Agent API 提交命令计划。</p>
            </div>
          ) : (
            <>
              <div className="agent-plan-summary">
                <h3>{plan.summary}</h3>
                <div>
                  <span>新增 {plan.diff.added.length}</span>
                  <span>修改 {plan.diff.changed.length}</span>
                  <span>删除 {plan.diff.removed.length}</span>
                  <span>{plan.commands.length} 条命令</span>
                </div>
              </div>
              {stale && plan.status === "pending" && (
                <div className="ai-message">
                  画布已变化，这份计划已过期。请让 Agent 重新读取场景。
                </div>
              )}
              <div className="agent-diff-list">
                {plan.diff.added.map((v) => (
                  <article key={v.id} className="agent-diff added">
                    <strong>+ 新增 {v.name}</strong>
                    <small>{v.id}</small>
                  </article>
                ))}
                {plan.diff.removed.map((v) => (
                  <article key={v.id} className="agent-diff removed">
                    <strong>− 删除 {v.name}</strong>
                    <small>{v.id}</small>
                  </article>
                ))}
                {plan.diff.changed.map((v) => (
                  <article key={v.id} className="agent-diff">
                    <header>
                      <strong>{v.name}</strong>
                      <small>{v.fields.join(" · ")}</small>
                    </header>
                    <div>
                      <pre>{JSON.stringify(v.before, null, 2)}</pre>
                      <ArrowRight size={14} />
                      <pre>{JSON.stringify(v.after, null, 2)}</pre>
                    </div>
                  </article>
                ))}
                {plan.diff.project.map((v) => (
                  <article key={v} className="agent-diff">
                    <strong>项目字段：{v}</strong>
                    <p>完整值见下方场景命令。</p>
                  </article>
                ))}
                <details>
                  <summary>查看完整场景命令</summary>
                  <pre>{JSON.stringify(plan.commands, null, 2)}</pre>
                </details>
              </div>
              <footer>
                <span className="hint">
                  {plan.status === "applied"
                    ? "已应用到当前可编辑场景，撤销记录保留在本次会话。"
                    : plan.status === "rejected"
                      ? "计划已拒绝，场景未改动。"
                      : "整份计划作为一次撤销操作执行。"}
                </span>
                <button
                  disabled={plan.status !== "pending" || busy}
                  onClick={() =>
                    void run(async () => {
                      await window.desktop.agentDecide(plan.id, "rejected");
                      setPlans(await window.desktop.agentPlans());
                    })
                  }
                >
                  <X size={14} />
                  拒绝
                </button>
                <button
                  className="primary"
                  disabled={plan.status !== "pending" || stale || busy}
                  onClick={apply}
                >
                  <Check size={14} />
                  应用计划
                </button>
              </footer>
            </>
          )}
        </section>
      </div>
    </Dialog>
  );
}
