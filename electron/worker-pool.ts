import type { PythonWorker } from "./python";

export type InferenceWorker = Pick<PythonWorker, "call" | "stop">;
type Task = {
  owner: string;
  op: string;
  args: unknown;
  timeout: number;
  resolve: (value: any) => void;
  reject: (error: Error) => void;
  settled: boolean;
  onStart?: () => void;
};
type Slot = { worker: InferenceWorker; task?: Task; idle?: ReturnType<typeof setTimeout> };

/** One request per process; only the owner of a request may cancel it. */
export class WorkerPool {
  private slots: Slot[] = [];
  private queue: Task[] = [];
  private limit = 1;
  constructor(private createWorker: () => InferenceWorker, private idleMs=0) {}
  setIdleMs(ms:number){
    if(this.idleMs===ms)return;
    this.idleMs=ms;
    for(const slot of this.slots)if(!slot.task && slot.idle)this.armIdle(slot);
  }
  private armIdle(slot:Slot){
    clearTimeout(slot.idle);
    if(!this.idleMs)return;
    slot.idle=setTimeout(()=>{slot.idle=undefined;if(!slot.task)slot.worker.stop()},this.idleMs);
    slot.idle.unref?.();
  }
  configure(limit: number) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 8)
      throw Error("无效的推理并发上限");
    this.limit = limit;
    for (const slot of this.slots.slice(limit))
      if (!slot.task) { clearTimeout(slot.idle); slot.worker.stop(); }
    this.pump();
  }
  call<T>(
    owner: string,
    op: string,
    args: unknown,
    timeout = 180000,
    onStart?: () => void,
  ) {
    return new Promise<T>((resolve, reject) => {
      this.queue.push({
        owner,
        op,
        args,
        timeout,
        resolve,
        reject,
        settled: false,
        onStart,
      });
      this.pump();
    });
  }
  private pump() {
    while (this.queue.length) {
      let slot = this.slots.slice(0, this.limit).find((s) => !s.task);
      if (!slot && this.slots.length < this.limit) {
        slot = { worker: this.createWorker() };
        this.slots.push(slot);
      }
      if (!slot) return;
      const task = this.queue.shift()!;
      clearTimeout(slot.idle);
      slot.task = task;
      const active = slot;
      void Promise.resolve()
        .then(() => {
          if (task.settled) throw Error("任务已取消");
          task.onStart?.();
          return active.worker.call(task.op, task.args, task.timeout);
        })
        .then(
          (value) => {
            if (!task.settled) task.resolve(value);
          },
          (error) => {
            if (!task.settled) task.reject(error);
          },
        )
        .finally(() => {
          task.settled = true;
          active.task = undefined;
          if(this.slots.indexOf(active)>=this.limit)active.worker.stop();
          else this.armIdle(active);
          this.pump();
        });
    }
  }
  cancel(owner: string, reason = "任务已取消") {
    const reject = (task: Task) => {
      if (task.settled) return;
      task.settled = true;
      task.reject(Error(reason));
    };
    for (const task of this.queue.filter((t) => t.owner === owner))
      reject(task);
    this.queue = this.queue.filter((t) => t.owner !== owner);
    for (const slot of this.slots) {
      if (slot.task?.owner !== owner) continue;
      reject(slot.task);
      slot.worker.stop(reason);
    }
  }
  stop(reason = "推理池已卸载") {
    for (const owner of new Set([
      ...this.queue.map((t) => t.owner),
      ...this.slots.flatMap((s) => (s.task ? [s.task.owner] : [])),
    ]))
      this.cancel(owner, reason);
    for (const slot of this.slots) {clearTimeout(slot.idle);if (!slot.task) slot.worker.stop(reason);}
  }
}
