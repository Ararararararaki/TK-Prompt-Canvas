import { test, expect } from "vitest";
import { WorkerPool } from "../electron/worker-pool";

test("Pool bounds real overlapping requests and cancellation belongs to one owner", async () => {
  let live = 0,
    peak = 0,
    stopped = 0;
  const releases: (() => void)[] = [];
  const pool = new WorkerPool(() => {
    let rejectCurrent: ((e: Error) => void) | undefined;
    return {
      call: <T>() =>
        new Promise<T>((resolve, reject) => {
          live++;
          peak = Math.max(peak, live);
          let done = false;
          const finish = (error?: Error) => {
            if (done) return;
            done = true;
            live--;
            if (error) reject(error);
            else resolve("ok" as T);
          };
          rejectCurrent = finish;
          releases.push(() => finish());
        }),
      stop(reason?: string) {
        stopped++;
        rejectCurrent?.(Error(reason));
      },
    };
  });
  pool.configure(2);
  const calls = [
    pool.call("A", "chat", {}),
    pool.call("B", "chat", {}),
    pool.call("A", "chat", {}),
    pool.call("B", "chat", {}),
  ];
  const settled = Promise.allSettled(calls);
  await new Promise((r) => setTimeout(r, 10));
  expect(live).toBe(2);
  pool.cancel("A");
  await new Promise((r) => setTimeout(r, 10));
  expect(stopped).toBe(1);
  expect(live).toBe(2);
  releases.forEach((release) => release());
  const result = await settled;
  expect(result.map((r) => r.status)).toEqual([
    "rejected",
    "fulfilled",
    "rejected",
    "fulfilled",
  ]);
  expect(peak).toBe(2);
  pool.stop();
});

test("Reconfiguration releases idle excess workers, sequential mode and failures keep the queue usable", async () => {
  let live = 0,
    peak = 0,
    stopped = 0;
  const pool = new WorkerPool(() => ({
    async call<T>(op: string) {
      live++;
      peak = Math.max(peak, live);
      await new Promise((r) => setTimeout(r, 5));
      live--;
      if (op === "bad") throw Error("fixture failure");
      return 1 as T;
    },
    stop() {
      stopped++;
    },
  }));
  pool.configure(3);
  await Promise.all([1, 2, 3].map(() => pool.call("A", "ok", {})));
  expect(peak).toBe(3);
  await new Promise((r) => setTimeout(r, 0));
  pool.configure(1);
  expect(stopped).toBe(2);
  peak = 0;
  const results = await Promise.allSettled([
    pool.call("B", "bad", {}),
    pool.call("B", "ok", {}),
  ]);
  expect(results.map((r) => r.status)).toEqual(["rejected", "fulfilled"]);
  expect(peak).toBe(1);
  pool.stop();
});
