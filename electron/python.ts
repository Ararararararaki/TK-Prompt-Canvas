import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import path from "node:path";
import crypto from "node:crypto";
export class PythonWorker {
  private child: ChildProcessWithoutNullStreams | null = null;
  private pending = new Map<
    string,
    {
      resolve: (value: any) => void;
      reject: (e: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  constructor(
    readonly resources: string,
    readonly cwd: string,
  ) {}
  private start() {
    if (this.child) return this.child;
    const child = spawn(
      path.join(this.resources, "runtime", "python.exe"),
      ["-I", "-B", path.join(this.resources, "backend", "worker.py")],
      {
        cwd: this.cwd,
        windowsHide: true,
        stdio: ["pipe", "pipe", "pipe"],
        env: {
          ...process.env,
          PYTHONIOENCODING: "utf-8",
          PYTHONDONTWRITEBYTECODE: "1",
        },
      },
    );
    this.child = child;
    let buffer = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      buffer += chunk;
      if (buffer.length > 12 * 1024 * 1024) {
        this.stop("推理响应超过大小限制");
        return;
      }
      let at;
      while ((at = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, at);
        buffer = buffer.slice(at + 1);
        try {
          const data = JSON.parse(line),
            p = this.pending.get(data.id);
          if (!p) continue;
          this.pending.delete(data.id);
          clearTimeout(p.timer);
          data.error
            ? p.reject(Error(String(data.error)))
            : p.resolve(data.result);
        } catch {
          this.stop("推理服务协议异常");
          return;
        }
      }
    });
    // ORT diagnostics may contain local model paths. Never forward stderr or credentials to UI.
    child.stderr.on("data", () => {});
    child.on("error", () => this.end(child, "独立 Python 运行时无法启动"));
    child.on("exit", () => this.end(child, "推理服务已停止"));
    return child;
  }
  private end(child: ChildProcessWithoutNullStreams, reason: string) {
    if (this.child !== child) return;
    this.child = null;
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(Error(reason));
    }
    this.pending.clear();
  }
  call<T = any>(op: string, args: unknown = {}, timeout = 180000): Promise<T> {
    const child = this.start(),
      id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => this.stop("推理任务超时；未自动重试"),
        timeout,
      );
      this.pending.set(id, { resolve, reject, timer });
      child.stdin.write(JSON.stringify({ id, op, args }) + "\n", (error) => {
        if (error) this.stop("推理服务通信失败");
      });
    });
  }
  stop(reason = "任务已取消，模型已卸载") {
    const child = this.child;
    if (!child) return;
    this.end(child, reason);
    child.kill();
  }
}
