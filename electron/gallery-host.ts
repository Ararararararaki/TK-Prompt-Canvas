import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, writeFileSync, readFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import type { HttpFetch } from "./http";

export class GalleryHost {
  private worker?: ChildProcessWithoutNullStreams;
  private ready?: Promise<string>;
  private token = randomUUID();
  private enabled = true;
  constructor(
    private resources: string,
    private settings?: string,
  ) {
    if (settings && existsSync(settings))
      this.enabled = readFileSync(settings, "utf8").trim() !== "comfy";
  }
  async mode(enabled?: boolean, restart = false) {
    if (enabled !== undefined && this.settings) {
      writeFileSync(this.settings, enabled ? "auto" : "comfy");
      this.enabled = enabled;
    }
    if (!this.enabled || restart) this.stop();
    const running = this.enabled && !!(await this.start());
    return { enabled: this.enabled, running };
  }
  stop() {
    const worker = this.worker;
    this.worker = undefined;
    this.ready = undefined;
    worker?.kill();
  }
  private start() {
    if (this.ready) return this.ready;
    const location = this.settings && path.join(path.dirname(this.settings), "gallery-runtime.txt");
    const root = process.env.TK_GALLERY_RUNTIME ||
      (location && existsSync(location) ? readFileSync(location, "utf8").trim() : "");
    if (!root || !path.isAbsolute(root)) return Promise.resolve("");
    const python = path.join(root, "python/python.exe");
    const adapters = path.join(
      root,
      "ComfyUI/custom_nodes/ComfyUI-Anima-Batch-LoRA/anima_backend",
    );
    if (
      !existsSync(python) ||
      !existsSync(path.join(adapters, "anima_gallery_sources.py"))
    )
      return Promise.resolve("");
    const proxy = "http://127.0.0.1:7890";
    const worker = (this.worker = spawn(
      python,
      [
        "-I",
        "-B",
        path.join(this.resources, "backend/gallery_host.py"),
        adapters,
      ],
      {
        windowsHide: true,
        env: {
          ...process.env,
          CANVAS_GALLERY_TOKEN: this.token,
          HTTP_PROXY: proxy,
          HTTPS_PROXY: proxy,
          NO_PROXY: "localhost,127.0.0.1",
        },
      },
    ));
    worker.stderr.resume();
    return (this.ready = new Promise<string>((resolve) => {
      const timer = setTimeout(() => worker.kill(), 10000);
      const finish = () => {
        clearTimeout(timer);
        if (this.worker === worker) {
          this.worker = undefined;
          this.ready = undefined;
        }
        resolve("");
      };
      worker.once("error", finish);
      worker.once("exit", finish);
      createInterface({ input: worker.stdout }).on("line", (line) => {
        if (/^READY \d+$/.test(line)) {
          clearTimeout(timer);
          resolve("http://127.0.0.1:" + line.slice(6));
        }
      });
    }));
  }
  async request(fetcher: HttpFetch, url: string, init?: RequestInit) {
    const u = new URL(url);
    if (
      this.enabled &&
      (!process.argv.includes("--tk-e2e") || u.port === "8188") &&
      u.pathname.startsWith("/anima/")
    ) {
      for (let attempt = 0; attempt < 2; attempt++) {
        const endpoint = await this.start();
        if (!endpoint) break;
        const headers = new Headers(init?.headers);
        headers.set("X-Canvas-Gallery", this.token);
        try {
          const response = await fetcher(endpoint + u.pathname + u.search, {
            ...init,
            headers,
            redirect: "error",
          });
          if (response.status !== 404) return response;
          break;
        } catch (err) {
          if (init?.signal?.aborted || attempt) throw err;
          if ((await this.ready) === endpoint) this.stop();
        }
      }
    }
    return fetcher(url, init);
  }
}
