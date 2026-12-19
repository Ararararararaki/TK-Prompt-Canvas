import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { z } from "zod";
import type { UpdateStatus } from "../shared/bridge";
import { responseBytes, type HttpFetch } from "./http";

const releases =
  "https://api.github.com/repos/Ararararararaki/TK-Prompt-Canvas/releases/";
const versionPattern =
  /^v(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;
const release = z.object({
  tag_name: z.string().regex(versionPattern),
  draft: z.literal(false),
  prerelease: z.literal(false),
  body: z.string().nullish(),
  assets: z.array(
    z.object({
      name: z.string(),
      id: z.number().int().positive(),
      size: z.number().int(),
      digest: z.string().nullable().optional(),
      state: z.string(),
    }),
  ),
});

export function selectUpdate(current: string, input: unknown) {
  const info = release.parse(input);
  const parts = (tag: string) => versionPattern.exec(tag)!.slice(1).map(Number);
  const before = parts("v" + current);
  if (
    (parts(info.tag_name)
      .map((v, i) => v - before[i])
      .find(Boolean) ?? 0) <= 0
  )
    return null;
  const name = "TK-Prompt-Canvas-" + info.tag_name + "-win-x64.zip";
  const asset = info.assets.find(
    (a) => a.name === name && a.state === "uploaded",
  );
  if (
    !asset ||
    asset.size <= 0 ||
    asset.size > 1024 ** 3 ||
    !asset.digest?.match(/^sha256:[0-9a-f]{64}$/)
  )
    throw Error("新版便携包或校验信息尚未就绪，请稍后检查。");
  return {
    url: releases + "assets/" + asset.id,
    size: asset.size,
    digest: asset.digest.slice(7),
    version: info.tag_name,
    notes: info.body?.split("## Windows x64")[0].trim().slice(0, 3000),
  };
}

export async function downloadPackage(
  response: Response,
  file: string,
  size: number,
  digest: string,
  progress: (pct: number) => void,
) {
  if (!response.ok || !response.body)
    throw Error("下载失败 HTTP " + response.status);
  const hash = crypto.createHash("sha256"),
    reader = response.body.getReader();
  const out = await fs.open(file, "wx");
  let received = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > size) throw Error("下载长度异常");
      hash.update(value);
      await out.writeFile(value);
      progress(Math.floor((received * 100) / size));
    }
    if (received !== size || hash.digest("hex") !== digest)
      throw Error("下载不完整或 SHA-256 校验失败，已停止安装。");
  } finally {
    await out.close();
    await reader.cancel().catch(() => {});
  }
}

export class PortableUpdates {
  private state: UpdateStatus;
  private candidate?: ReturnType<typeof selectUpdate>;
  private controller?: AbortController;
  private staged?: string;
  constructor(
    private version: string,
    private fetch: HttpFetch,
    portable: boolean,
    private dataRoot: string,
    private close: () => void,
    private background: boolean,
  ) {
    this.state = { phase: "idle", message: "检查 GitHub 稳定版", portable };
  }

  action(action: unknown) {
    if (
      action === "cancel" &&
      ["checking", "downloading"].includes(this.state.phase)
    )
      this.controller?.abort();
    if (!this.controller && !this.staged) {
      if (action === "check") void this.run(false);
      if (
        action === "install" &&
        this.state.portable &&
        this.candidate &&
        this.state.phase === "available"
      )
        void this.run(true);
    }
    return this.state;
  }

  private async run(install: boolean) {
    const ctl = (this.controller = new AbortController());
    const { portable } = this.state;
    const timer = setTimeout(
      () => ctl.abort("timeout"),
      install ? 20 * 60_000 : 25_000,
    );
    let dir: string | undefined;
    try {
      const options = { signal: ctl.signal, credentials: "omit" as const };
      const pkg = this.candidate;
      if (!install || !pkg) {
        this.state = { portable, phase: "checking", message: "正在检查更新…" };
        this.candidate = null;
        const res = await this.fetch(releases + "latest", options);
        if (res.status === 403 || res.status === 429)
          throw Error("GitHub 请求受限，请稍后重试。");
        const buf = await responseBytes(res, 1024 * 1024);
        ctl.signal.throwIfAborted();
        const update = (this.candidate = selectUpdate(
          this.version,
          JSON.parse(buf.toString("utf8")),
        ));
        this.state = update
          ? {
              portable,
              phase: "available",
              version: update.version,
              notes: update.notes,
              message:
                update.version +
                " · " +
                Math.ceil(update.size / 1024 ** 2) +
                " MB" +
                (portable ? "" : " · 源码版仅可检查"),
            }
          : { portable, phase: "latest", message: "已是最新稳定版" };
        return;
      }
      this.state = {
        ...this.state,
        phase: "downloading",
        progress: 0,
        message: "正在下载",
      };
      const root = path.dirname(process.execPath);
      if (
        path.basename(process.execPath) !== "TK Prompt Canvas.exe" ||
        /^(resources|locales)([\\/]|$)/i.test(
          path.relative(root, this.dataRoot),
        )
      )
        throw Error(
          "程序位置或数据目录不适合原地更新，请使用独立的便携版目录。",
        );
      const disk = await fs.statfs(root);
      if (disk.bavail * disk.bsize < pkg.size * 4)
        throw Error(
          "磁盘空间不足，请预留至少 " +
            Math.ceil((pkg.size * 4) / 1024 ** 2) +
            " MB。",
        );
      dir = await fs.mkdtemp(path.join(root, "TK-Update-"));
      const helper = path.join(dir, "CanvasUpdate.exe");
      await fs.copyFile(
        path.join(root, "resources", "CanvasUpdate.exe"),
        helper,
      );
      const zip = path.join(dir, "package.zip");
      const response = await this.fetch(pkg.url, {
        ...options,
        headers: { Accept: "application/octet-stream" },
      });
      await downloadPackage(response, zip, pkg.size, pkg.digest, (p) => {
        this.state.progress = p;
      });
      ctl.signal.throwIfAborted();
      this.state = {
        portable,
        phase: "extracting",
        message: "校验通过，正在解压…",
      };
      await promisify(execFile)(helper, ["extract"], {
        cwd: dir,
        windowsHide: true,
        timeout: 300000,
      });
      await fs.unlink(zip);
      this.staged = dir;
      dir = undefined;
      this.state = {
        portable,
        phase: "closing",
        message: "正在保存项目并重启…",
      };
      this.close();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      const reason = ctl.signal.aborted
        ? ctl.signal.reason === "timeout"
          ? "连接超时，请重试。"
          : "已取消更新。"
        : /EACCES|EPERM|EROFS/.test(msg)
          ? "目录不可写，请将便携版移至可写文件夹。"
          : /ENOSPC/.test(msg)
            ? "磁盘空间不足。"
            : this.state.phase === "extracting"
              ? "解压失败，原版本未改动。"
              : /^[\u4e00-\u9fff]/.test(msg)
                ? msg
                : "无法获取更新，请检查 GitHub 连接及本机代理 127.0.0.1:7890。";
      if (dir)
        await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
      this.state = { portable, phase: "error", message: reason };
    } finally {
      clearTimeout(timer);
      this.controller = undefined;
    }
  }

  failedClose() {
    if (!this.staged) return;
    void fs.rm(this.staged, { recursive: true, force: true }).catch(() => {});
    this.staged = undefined;
    this.state = {
      portable: true,
      phase: "error",
      message: "保存或重启失败，更新已停止，请保存项目后重试。",
    };
  }

  async afterSave() {
    const dir = this.staged;
    if (!dir) return;
    const child = spawn(
      path.join(dir, "CanvasUpdate.exe"),
      [String(process.pid)],
      {
        cwd: dir,
        windowsHide: true,
        detached: true,
        stdio: "ignore",
        env: {
          ...process.env,
          TK_CANVAS_DATA: this.dataRoot,
          TK_UPDATE_TEST: this.background ? "1" : "0",
        },
      },
    );
    await new Promise<void>((resolve, reject) => {
      child.once("error", reject);
      child.once("spawn", resolve);
    });
    child.unref();
  }
}
