import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { setImmediate } from "node:timers/promises";
import type { Asset } from "../shared/model";
import type { ImportSummary, ImportPage } from "../shared/imports";
import { assetSchema } from "../shared/model";
import { z } from "zod";
import { importedFolder } from "../shared/asset-folders";
import { supported } from "./assets";

const limit = 20000;
const stateSchema = z.object({
  id: z.string().uuid(),
  projectId: z.string().min(1).max(100),
  roots: z.array(z.string()).max(30),
  phase: z.enum([
    "scanning",
    "importing",
    "paused",
    "completed",
    "cancelled",
    "failed",
  ]),
  stage: z.enum(["scanning", "importing"]),
  directories: z.array(z.string()).max(100000),
  seen: z.array(z.string()).max(100000),
  files: z.array(z.string()).max(limit),
  cursor: z.number().int().min(0).max(limit),
  assets: z.array(assetSchema).max(limit),
  errors: z.array(z.string()).max(100),
  errorCount: z.number().int().min(0),
  current: z.string(),
  limited: z.boolean(),
});
type State = z.infer<typeof stateSchema>;
const canonical = (s: string) => path.resolve(s).toLowerCase();

/** Filesystem work has its own checkpoint. Accepted assets enter Scene Command once. */
export class FolderImports {
  private state: State | null = null;
  private running: Promise<void> | null = null;
  private pauseRequested = false;
  private cancelRequested = false;
  constructor(
    private folder: string,
    private register: (file: string) => Promise<Asset>,
  ) {}
  private get checkpoint() {
    return path.join(this.folder, "folder-import.json");
  }
  private async persist() {
    await fs.mkdir(this.folder, { recursive: true });
    const temp = this.checkpoint + ".tmp";
    await fs.writeFile(temp, JSON.stringify(this.state));
    await fs.rename(temp, this.checkpoint);
  }
  private async restore() {
    if (this.state) return;
    try {
      const text = await fs.readFile(this.checkpoint, "utf8");
      if (Buffer.byteLength(text) > 48 * 1024 * 1024)
        throw Error("导入记录过大");
      this.state = stateSchema.parse(JSON.parse(text));
      if (["scanning", "importing"].includes(this.state.phase))
        this.state.phase = "paused";
    } catch (e: any) {
      if (e.code !== "ENOENT")
        throw Error("导入记录无法读取，原件保留：" + String(e));
    }
  }
  async status(projectId?: string): Promise<ImportSummary | null> {
    await this.restore();
    const s = this.state;
    if (!s || (projectId && s.projectId !== projectId)) return null;
    return {
      id: s.id,
      projectId: s.projectId,
      roots: s.roots,
      phase: s.phase,
      directories: s.seen.length,
      found: s.files.length,
      processed: s.cursor,
      imported: s.assets.length,
      errorCount: s.errorCount,
      errors: [...s.errors],
      current: s.current,
      limited: s.limited,
    };
  }
  async start(projectId: string, roots: string[]) {
    if (this.running) throw Error("已有导入任务，请先暂停");
    await this.restore();
    // Do not replace an unconsumed checkpoint without an explicit new import action.
    const normalized = [
      ...new Map(roots.map((r) => [canonical(r), path.resolve(r)])).values(),
    ];
    if (!normalized.length || normalized.length > 30)
      throw Error("请选择 1–30 个目录");
    for (const root of normalized) {
      const stat = await fs.lstat(root);
      if (!stat.isDirectory() || stat.isSymbolicLink())
        throw Error("请选择实际目录，不能是链接：" + root);
    }
    if (this.state) {
      // Retain the previous reviewed job, including errors and partial results.
      await fs.copyFile(
        this.checkpoint,
        path.join(this.folder, this.state.id + ".json"),
      );
    }
    this.state = {
      id: crypto.randomUUID(),
      projectId,
      roots: normalized,
      phase: "scanning",
      stage: "scanning",
      directories: [...normalized].reverse(),
      seen: [],
      files: [],
      cursor: 0,
      assets: [],
      errors: [],
      errorCount: 0,
      current: "",
      limited: false,
    };
    await this.persist();
    this.launch();
    return (await this.status())!;
  }
  private launch() {
    this.pauseRequested = false;
    this.cancelRequested = false;
    this.running = this.run().finally(() => {
      this.running = null;
    });
  }
  async pause() {
    this.pauseRequested = true;
    await this.running;
    return this.status();
  }
  async resume(id: string) {
    await this.restore();
    if (!this.state || this.state.id !== id) throw Error("导入任务不存在");
    if (this.running) return this.status();
    if (this.state.phase === "cancelled")
      throw Error("导入已终止，请新建导入任务");
    if (this.state.phase === "completed") return this.status();
    this.state.phase = this.state.stage;
    this.launch();
    return this.status();
  }
  async cancel(id: string) {
    await this.restore();
    if (!this.state || this.state.id !== id) throw Error("导入任务不存在");
    if (["completed", "cancelled"].includes(this.state.phase))
      return this.status();
    this.cancelRequested = true;
    this.pauseRequested = true;
    // Let the current read-only image operation finish; nothing else starts.
    await this.running;
    this.state.phase = "cancelled";
    this.state.current = "";
    await this.persist();
    return this.status();
  }
  async page(id: string, offset: number, folderOffset?: number): Promise<ImportPage> {
    await this.restore();
    const s = this.state;
    if (!s || s.id !== id) throw Error("导入任务不存在");
    return {
      ...(folderOffset===undefined ? {} : {folders:s.seen.slice(folderOffset,folderOffset+500).map(d=>importedFolder(d,s.roots)).filter(f=>f!==null),nextFolder:Math.min(folderOffset+500,s.seen.length)}),
      assets: s.assets.slice(offset, offset + 500),
      next: Math.min(offset + 500, s.assets.length),
      total: s.assets.length,
    };
  }
  private error(message: string) {
    const s = this.state!;
    s.errorCount++;
    if (s.errors.length < 100) s.errors.push(message);
  }
  private async run() {
    const s = this.state!,
      seen = new Set(s.seen.map(canonical)),
      files = new Set(s.files.map(canonical));
    try {
      if (s.stage === "scanning") {
        while (s.directories.length && !this.pauseRequested) {
          const dir = s.directories.pop()!,
            key = canonical(dir);
          if (seen.has(key)) continue;
          seen.add(key);
          s.seen.push(dir);
          s.current = dir;
          try {
            const entries = (
              await fs.readdir(dir, { withFileTypes: true })
            ).sort((a, b) => a.name.localeCompare(b.name));
            for (const entry of entries) {
              // Junctions / symlinks never expand the selected tree.
              if (entry.isSymbolicLink()) continue;
              const file = path.join(dir, entry.name);
              if (entry.isDirectory()) {
                if (seen.size + s.directories.length >= 100000) {
                  s.limited = true;
                  continue;
                }
                s.directories.push(file);
              } else if (
                entry.isFile() &&
                supported.test(entry.name) &&
                !files.has(canonical(file))
              ) {
                if (s.files.length >= limit) {
                  s.limited = true;
                  continue;
                }
                files.add(canonical(file));
                s.files.push(file);
              }
            }
          } catch (e) {
            this.error(dir + "：" + String(e));
          }

          if (seen.size % 20 === 0) await this.persist();
          await setImmediate();
        }
        if (!s.directories.length) {
          s.stage = "importing";
          s.phase = "importing";
        }
        await this.persist();
      }
      while (
        s.stage === "importing" &&
        s.cursor < s.files.length &&
        !this.pauseRequested
      ) {
        const file = s.files[s.cursor];
        s.current = file;
        try {
          s.assets.push(await this.register(file));
        } catch (e) {
          this.error(path.basename(file) + "：" + String(e));
        }
        s.cursor++;
        if (s.cursor % 10 === 0) await this.persist();
        await setImmediate();
      }
      s.phase = this.cancelRequested
        ? "cancelled"
        : this.pauseRequested
          ? "paused"
          : "completed";
      s.current = "";
      await this.persist();
    } catch (e) {
      s.phase = "failed";
      this.error(String(e));
      await this.persist().catch(() => {});
    }
  }
}
