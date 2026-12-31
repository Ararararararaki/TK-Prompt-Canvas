import crypto from "node:crypto";
import type { BrowserWindow } from "electron";
import type { AgentBridge } from "./agent";
import type { Command } from "../shared/scene/commands";

type Pending = {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
};

/**
 * 主进程 → 渲染进程的请求桥。
 *
 * 渲染进程是唯一能出图（Konva）与改场景（唯一 store）的地方，所以 Agent 的
 * 「应用命令」与「画面快照」都必须绕回渲染进程执行，而不是在主进程复制一份状态。
 * 一次请求一个 id，超时即失败，不留悬挂。
 */
export class WindowAgentBridge implements AgentBridge {
  private pending = new Map<string, Pending>();
  constructor(private readonly window: () => BrowserWindow | null) {}

  private request<T>(kind: string, payload: unknown, timeoutMs = 30000) {
    const win = this.window();
    if (!win || win.isDestroyed())
      return Promise.reject(Error("桌面窗口未就绪"));
    const id = crypto.randomUUID();
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(Error(`桌面窗口未在 ${timeoutMs / 1000} 秒内响应`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject,
        timer,
      });
      win.webContents.send("tk:agent-request", { id, kind, payload });
    });
  }

  /** 渲染进程回报结果。未知 id 直接丢弃（超时后晚到的响应）。 */
  respond(
    id: string,
    result: { ok: boolean; value?: unknown; error?: string },
  ) {
    const entry = this.pending.get(id);
    if (!entry) return { accepted: false };
    this.pending.delete(id);
    clearTimeout(entry.timer);
    if (result?.ok) entry.resolve(result.value);
    else entry.reject(Error(result?.error || "渲染进程未返回结果"));
    return { accepted: true };
  }

  export(maxEdge: number) {
    return this.request<{
      png: string;
      width: number;
      height: number;
      mime: string;
    }>("export", { maxEdge }, 45000);
  }

  async apply(
    commands: Command[],
    summary: string,
    expected?: string,
    focus?: import("../shared/agent/stage").Focus,
  ) {
    await this.request("apply", { commands, summary, expected, focus }, 20000);
  }

  /** 关闭窗口或退出前清空悬挂请求，避免计时器拖住进程。 */
  dispose() {
    for (const [, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.reject(Error("窗口已关闭"));
    }
    this.pending.clear();
  }
}
