import { afterEach, expect, it } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { FolderImports } from "../electron/imports";
import type { Asset } from "../shared/model";

const temporary: string[] = [];
afterEach(async () => {
  for (const p of temporary.splice(0))
    await fs.rm(p, { recursive: true, force: true });
});
async function fixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "tk-import-"));
  temporary.push(root);
  await fs.mkdir(path.join(root, "source", "nested"), { recursive: true });
  for (const f of ["a.PNG", "nested/b.jpg", "nested/bad.webp", "ignore.txt"])
    await fs.writeFile(path.join(root, "source", f), "fixture");
  return root;
}
const asset = (file: string): Asset => ({
  id: file,
  name: path.basename(file),
  path: file,
  width: 10,
  height: 10,
  hash: "a".repeat(64),
  bytes: 7,
  modified: 1,
  managed: false,
});
async function settled(job: FolderImports) {
  for (let i = 0; i < 300; i++) {
    const s = await job.status();
    if (s && ["completed", "failed", "paused"].includes(s.phase)) return s;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw Error("job timed out");
}
it("递归读取、重叠根去重、逐文件容错且不修改源文件", async () => {
  const root = await fixture(),
    source = path.join(root, "source");
  const job = new FolderImports(path.join(root, "data"), async (f) => {
    if (f.endsWith("bad.webp")) throw Error("bad image");
    return asset(f);
  });
  const start = await job.start("p", [source, path.join(source, "nested")]);
  const s = await settled(job);
  expect([s.found, s.processed, s.imported, s.errorCount]).toEqual([
    3, 3, 2, 1,
  ]);
  expect(
    (await job.page(start.id, 0)).assets.map((a) => a.name).sort(),
  ).toEqual(["a.PNG", "b.jpg"]);
  expect(await fs.readFile(path.join(source, "a.PNG"), "utf8")).toBe("fixture");
  expect(await job.status("other-project")).toBeNull();
});
it("暂停检查点可由新服务恢复，已完成图片不会重新推理", async () => {
  const root = await fixture(),
    folder = path.join(root, "data");
  let count = 0;
  const job = new FolderImports(folder, async (f) => {
    count++;
    await new Promise((r) => setTimeout(r, 15));
    return asset(f);
  });
  const start = await job.start("p", [path.join(root, "source")]);
  await new Promise((r) => setTimeout(r, 20));
  const paused = await job.pause();
  expect(paused?.phase).toBe("paused");
  const restored = new FolderImports(folder, async (f) => {
    count++;
    return asset(f);
  });
  expect((await restored.status())?.processed).toBe(paused?.processed);
  await restored.resume(start.id);
  const done = await settled(restored);
  expect(done.imported).toBe(3);
  expect(count).toBe(3);
});
it("处理中终止：只收尾当前文件，保存已导入素材，重启后不能继续旧任务", async () => {
  const root = await fixture(),
    folder = path.join(root, "data");
  let release!: () => void,
    started!: () => void,
    count = 0;
  const entered = new Promise<void>((r) => (started = r)),
    gate = new Promise<void>((r) => (release = r));
  const job = new FolderImports(folder, async (f) => {
    count++;
    started();
    await gate;
    return asset(f);
  });
  const start = await job.start("p", [path.join(root, "source")]);
  await entered;
  const stopping = job.cancel(start.id);
  release();
  const stopped = await stopping;
  expect(stopped).toMatchObject({
    phase: "cancelled",
    processed: 1,
    imported: 1,
  });
  expect(count).toBe(1);
  expect((await job.page(start.id, 0)).assets).toHaveLength(1);
  const restored = new FolderImports(folder, async (f) => {
    count++;
    return asset(f);
  });
  expect((await restored.status())?.phase).toBe("cancelled");
  await expect(restored.resume(start.id)).rejects.toThrow("已终止");
  expect(count).toBe(1);
  await restored.start("p", [path.join(root, "source")]);
  expect((await settled(restored)).imported).toBe(3);
  expect(await fs.readFile(path.join(root, "source", "a.PNG"), "utf8")).toBe(
    "fixture",
  );
});
it("扫描暂停后仍可终止，过期任务 ID 不能取消新任务", async () => {
  const root = await fixture(),
    job = new FolderImports(path.join(root, "data"), async (f) => asset(f));
  const first = await job.start("p", [path.join(root, "source")]);
  await job.pause();
  expect((await job.cancel(first.id))?.phase).toBe("cancelled");
  const next = await job.start("p", [path.join(root, "source")]);
  await job.pause();
  await expect(job.cancel(first.id)).rejects.toThrow("不存在");
  expect((await job.status())?.id).toBe(next.id);
});
