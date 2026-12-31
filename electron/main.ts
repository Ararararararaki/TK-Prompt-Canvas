import {stageShelf} from "./stage-presets";
import { PortableUpdates } from "./updates";
import {pngStageGraph} from "./stage-reference";
import {stageFromGraph} from "../shared/stage-reference";
import {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  protocol,
  net,
  Menu,
  clipboard,
  ClipboardItem,
  shell,
  session,
  safeStorage,
} from "electron";
import sharp from "sharp";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { z } from "zod";
import { aiConfigSchema, aiPresetCollectionSchema } from "../shared/ai";
import {
  projectSchema,
  nodeSchema,
  assetSchema,
  entitySchema,
  regionSchema,
  cropSchema,
  type Project,
} from "../shared/model";
import { illustrations } from "./illustrations";
import {PersonalLibrary} from "./personal-library";
import { AssetRegistry } from "./assets";
import {
  gallerySearchInput,
  gallerySuggestInput,
  ToolkitGallery,
} from "./gallery";
import { importWebImages } from "./web-images";
import { FolderImports } from "./imports";
import { ObjectLibraries } from "./objects";
import { LoraService } from "./loras";
import { CharacterCatalog } from "./characters";
import { CharacterArtwork } from "./character-artwork";
import { characterBrowseSchema } from "../shared/characters";
import { GenerationService } from "./generation";
import type { HttpFetch } from "./http";
import { sessionFetch } from "./proxyFetch";
import { AiService } from "./ai";
import { CharacterResearch } from "./character-research";
import { AgentService } from "./agent";
import { WindowAgentBridge } from "./agent-window";
import { readProject, writeProject } from "./persistence";

const appRoot = path.resolve(__dirname, "../..");
const dataArgument = process.argv
  .find((v) => v.startsWith("--data="))
  ?.slice(7);
const dataRoot = path.resolve(
  dataArgument ||
    process.env.TK_CANVAS_DATA ||
    (app.isPackaged
      ? path.join(path.parse(process.execPath).root, "TK_Prompt_Canvas_Data")
      : path.join(appRoot, "data")),
);
// Explicit, isolated E2E runs can render and accept CDP input without showing a window.
const backgroundTest =
  process.argv.includes("--tk-e2e") &&
  process.env.TK_CANVAS_BACKGROUND_TEST === "1" &&
  !!(dataArgument || process.env.TK_CANVAS_DATA);
fs.mkdirSync(dataRoot, { recursive: true });
app.setPath("userData", path.join(dataRoot, "electron"));
app.setName("TK Prompt Canvas");
app.setAppUserModelId("com.tk.promptcanvas");
protocol.registerSchemesAsPrivileged([
  {
    scheme: "tkasset",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);
const lock = app.requestSingleInstanceLock();
let win: BrowserWindow | null = null,
  allowClose = false,
  currentFile: string | null = null,
  closing = false;
let saveQueue: Promise<unknown> = Promise.resolve();
const registry = new AssetRegistry(dataRoot),
  recovery = path.join(dataRoot, "recovery.tkcanvas"),
  sessionFile = path.join(dataRoot, "session.json");
const clipMime = "web application/x.tk-prompt-canvas";
const objects = new ObjectLibraries(
  dataRoot,
  path.join(
    app.isPackaged ? process.resourcesPath : appRoot,
    "objects",
    "catalog.json",
  ),
  registry,
);
const folderImports = new FolderImports(
  path.join(dataRoot, "imports"),
  (file) => registry.register(file),
);
let apiFetch: HttpFetch = (url, init) => net.fetch(url, init);
const updates = new PortableUpdates(app.getVersion(), (url, init) => apiFetch(url, init),
  app.isPackaged && process.platform === "win32" && process.arch === "x64",
  dataRoot, () => win?.close(), backgroundTest);
const loras = new LoraService(dataRoot, (url, init) => apiFetch(url, init));
import { GalleryHost } from "./gallery-host";
const galleryHost=new GalleryHost(app.isPackaged ? process.resourcesPath : appRoot,path.join(dataRoot,"gallery-mode.txt"));
app.on("before-quit",()=>galleryHost.stop());
const gallery = new ToolkitGallery(
  registry,
  (url, init) => galleryHost.request(apiFetch,url, init),
  async () => (await loras.config()).comfyUrl,
);
const galleryKey = z.string().regex(/^[a-f0-9]{32}$/);
const characterArtwork = new CharacterArtwork(dataRoot, registry, (url, init) => apiFetch(url, init));
const characters = new CharacterCatalog(
  dataRoot,
  (url, init) => apiFetch(url, init),
  async () => (await loras.config()).comfyUrl,
  characterArtwork,
);
const generation = new GenerationService(
  dataRoot,
  loras,
  registry,
  (url, init) => apiFetch(url, init),
);
const characterResearch = new CharacterResearch(
  dataRoot,
  (url, init) => apiFetch(url, init),
  characters,
);
const ai = new AiService(
  dataRoot,
  app.isPackaged ? process.resourcesPath : appRoot,
  registry,
  {
    get: async () => {
      const file = path.join(dataRoot, "ai", "api-key.dpapi");
      try {
        return safeStorage.decryptString(await fsp.readFile(file));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return "";
        throw Error("API Key 无法解密，请重新保存");
      }
    },
    set: async (key) => {
      if (!safeStorage.isEncryptionAvailable())
        throw Error("Windows 安全存储不可用");
      const file = path.join(dataRoot, "ai", "api-key.dpapi");
      await fsp.mkdir(path.dirname(file), { recursive: true });
      const temporary = file + ".tmp";
      await fsp.writeFile(temporary, safeStorage.encryptString(key));
      await fsp.rename(temporary, file);
    },
  },
  undefined,
  characterResearch,
  characterArtwork,
  async()=>{const file=await characters.localFile();return file?path.join(path.dirname(file),"data","danbooru_tags_zh.json"):undefined;},
);
const agent = new AgentService(dataRoot, (messages) => ai.chat(messages)),
  agentWindow = new WindowAgentBridge(() => win);
// stop 在首次 await 前同步移除本实例的连接文件。
app.on("before-quit", () => void agent.stop());
agent.configure({
  bridge: agentWindow,
  app: { name: "TK Prompt Canvas", version: app.getVersion() },
  workflow: { comfyUrl: null },
});
const agentPolicyPatch = z.object({
  direct: z.boolean().optional(),
  allowStageRun:z.boolean().optional(),
  allowDelete: z.boolean().optional(),
  allowCanvasResize: z.boolean().optional(),
  allowPromptWrite: z.boolean().optional(),
});
const agentResponse = z.object({
  ok: z.boolean(),
  value: z.unknown().optional(),
  error: z.string().max(4000).optional(),
});
const clipSchema = z.object({
  format: z.literal("tk-canvas/1"),
  nodes: z.array(nodeSchema).max(20000),
  assets: z.array(assetSchema).max(20000),
  entities: z.array(entitySchema).max(20000),
  regions: z.array(regionSchema).max(20000).default([]),
});
function trusted(e: Electron.IpcMainInvokeEvent) {
  if (
    !win ||
    e.sender !== win.webContents ||
    e.senderFrame !== win.webContents.mainFrame
  )
    throw Error("请求窗口不受信任");
}
function handle(name: string, fn: (...args: any[]) => unknown) {
  ipcMain.handle("tk:" + name, async (e, ...args) => {
    trusted(e);
    try {
      return await fn(...args);
    } catch (error) {
      if (name === "bootstrap") currentFile = null;
      throw error;
    }
  });
}
function persistSession() {
  fs.writeFileSync(sessionFile, JSON.stringify({ file: currentFile }));
}
function serialize<T>(fn: () => T | Promise<T>): Promise<T> {
  const next = saveQueue.then(fn);
  saveQueue = next.catch(() => {});
  return next;
}
async function loaded(project: Project | null) {
  return {
    project,
    file: currentFile,
    dataRoot,
    ...(project
      ? await registry.restore(project.assets)
      : { missing: [], changed: [] }),
  };
}
function pngBuffer(raw: unknown) {
  if (
    typeof raw !== "string" ||
    raw.length > 90 * 1024 * 1024 ||
    !raw.startsWith("data:image/png;base64,")
  )
    throw Error("无效 PNG");
  return Buffer.from(raw.slice(22), "base64");
}

if (!lock) app.quit();
else {
  app.on("second-instance", () => {
    if (!backgroundTest) {
      win?.show();
      win?.focus();
    }
  });
  app
    .whenReady()
    .then(async () => {
      Menu.setApplicationMenu(null);
      const apiSession = session.fromPartition("tk-api", { cache: false });
      await apiSession.setProxy({
        mode: "fixed_servers",
        proxyRules: "http=127.0.0.1:7890;https=127.0.0.1:7890",
        proxyBypassRules: "localhost;127.0.0.1;[::1]",
      });
      apiFetch = sessionFetch(apiSession);
      handle("update", action => updates.action(action));
      protocol.handle("tkasset", async (request) => {
        try {
          const u = new URL(request.url);
          if (u.hostname === "gallery" && request.method === "GET")
            return await gallery.preview(
              galleryKey.parse(u.pathname.slice(1)),
              u.searchParams.get("full") === "1"
                ? "full"
                : u.searchParams.get("size") === "hover"
                  ? "hover"
                  : "thumb",
            );
          if (
            u.hostname === "object" &&
            request.method === "GET" &&
            /^\/[a-f0-9]{32}$/.test(u.pathname)
          ) {
            const response = await net.fetch(
              pathToFileURL(await objects.preview(u.pathname.slice(1))).href,
            );
            return new Response(response.body, {
              status: response.status,
              headers: {
                "Content-Type": "image/png",
                "Access-Control-Allow-Origin": "*",
                "Cache-Control": "no-cache",
              },
            });
          }
          if (
            u.hostname === "character" &&
            request.method === "GET" &&
            (/^\/[a-f0-9]{32}$/.test(u.pathname) || u.pathname === "/portrait")
          ) {
            // Saved projects carry their original thumb URL, not a transient browse key.
            // CharacterArtwork validates the Animadex origin/path before any cache or network access.
            const thumb = u.searchParams.get("thumb") ?? "";
            if (u.pathname === "/portrait" && (!thumb || thumb.length > 2000))
              return new Response("Invalid portrait", { status: 400 });
            const file = u.pathname === "/portrait"
              ? await characterArtwork.preview({ thumb })
              : await characters.preview(u.pathname.slice(1));
            const response = await net.fetch(
              pathToFileURL(file).href,
            );
            return new Response(response.body, {
              status: response.status,
              headers: {
                "Content-Type": "image/png",
                "Access-Control-Allow-Origin": "*",
                "Cache-Control": "no-cache",
              },
            });
          }
          if (
            u.hostname === "lora" &&
            request.method === "GET" &&
            /^\/[a-f0-9]{32}$/.test(u.pathname)
          ) {
            const response = await net.fetch(
              pathToFileURL(await loras.preview(u.pathname.slice(1))).href,
            );
            return new Response(response.body, {
              status: response.status,
              headers: {
                "Content-Type": "image/webp",
                "Access-Control-Allow-Origin": "*",
                "Cache-Control": "public, max-age=3600",
              },
            });
          }
          const entry = registry.entries.get(u.pathname.slice(1));
          if (u.hostname !== "image" || request.method !== "GET" || !entry)
            return new Response("Offline", {
              status: 404,
              headers: { "Access-Control-Allow-Origin": "*" },
            });
          const file =
            u.searchParams.get("full") === "1"
              ? await registry.original(entry.asset.id)
              : entry.proxy;
          const response = await net.fetch(pathToFileURL(file).href);
          return new Response(response.body, {
            status: response.status,
            headers: {
              "Content-Type":
                response.headers.get("Content-Type") || "image/png",
              "Access-Control-Allow-Origin": "*",
              "Cache-Control":
                u.searchParams.get("full") === "1"
                  ? "no-store"
                  : "public, max-age=3600",
            },
          });
        } catch (error) {
          if (process.argv.includes("--tk-e2e"))
            console.warn("[TK-ASSET]", String(error));
          return new Response("Unavailable", {
            status: 404,
            headers: { "Access-Control-Allow-Origin": "*" },
          });
        }
      });
      win = new BrowserWindow({
        width: 1540,
        height: 990,
        minWidth: 1000,
        minHeight: 700,
        show: false,
        skipTaskbar: backgroundTest,
        focusable: !backgroundTest,
        frame: false,
        backgroundColor: "#efe7d8",
        webPreferences: {
          preload: path.join(__dirname, "preload.js"),
          contextIsolation: true,
          sandbox: true,
          nodeIntegration: false,
          webSecurity: true,
          backgroundThrottling: !backgroundTest,
          additionalArguments: process.argv.includes("--tk-e2e")
            ? ["--tk-e2e"]
            : [],
        },
      });
      win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
      win.webContents.on("will-navigate", (e) => e.preventDefault());
      win.webContents.session.setPermissionRequestHandler((_web, _perm, cb) =>
        cb(false),
      );
      handle("bootstrap", async () => {
        try {
          const session = JSON.parse(fs.readFileSync(sessionFile, "utf8"));
          currentFile = typeof session.file === "string" ? session.file : null;
        } catch {}
        const warnings: string[] = [];
        let saved: Project | null = null,
          project: Project | null = null;
        if (currentFile) {
          try {
            saved = readProject(currentFile);
          } catch {
            warnings.push("上次项目无法读取，原文件已保留；恢复草稿将另存。");
            currentFile = null;
          }
        }
        if (fs.existsSync(recovery)) {
          try {
            project = readProject(recovery);
          } catch {
            const backupFolder = path.join(dataRoot, "backups");
            fs.mkdirSync(backupFolder, { recursive: true });
            const backup = path.join(
              backupFolder,
              `recovery-unreadable-${Date.now()}.tkcanvas`,
            );
            // Move only this known recovery file; retain the complete original.
            fs.renameSync(recovery, backup);
            warnings.push(`恢复文件不可读，完整原件已保留：${backup}`);
          }
        }
        project ??= saved;
        return { ...(await loaded(project)), warnings };
      });
      handle("import-web-images", (urls: unknown) =>
        importWebImages(
          registry,
          apiFetch,
          z.array(z.string().max(8192)).max(8).parse(urls),
        ),
      );
      handle(
        "asset-save-copy",
        (assetId: unknown, crop: unknown, name: unknown) =>
          registry.saveCopy(
            z.string().min(1).max(100).parse(assetId),
            crop === undefined ? undefined : cropSchema.parse(crop),
            name === undefined ? undefined : z.string().max(500).parse(name),
          ),
      );
      const personal=new PersonalLibrary(registry, characterArtwork);
      agent.configure({services:{
        personal:()=>personal.list(),
        illustrations:async()=> (await illustrations(registry)).filter(row=>row.card.id.startsWith("sb-")),
        objects:()=>objects.catalog(),object:key=>objects.materialize(key),
        characters:async(q,online)=>online?characterResearch.search(q,(await ai.config()).bridgeUrl):characters.search(q,false),
        gallery:input=>gallery.search(gallerySearchInput.parse(input)),
        importImage:(key,sample)=>gallery.import(galleryKey.parse(key),sample),
        run:(p,id)=>ai.runPromptGraphNode(p,id)
      }})
      handle("illustrations",()=>illustrations(registry));
      handle("personal-list",()=>personal.list());
      handle("personal-import",(card:unknown)=>personal.importCard(card));
      handle("personal-save",(card:unknown)=>personal.save(card));
      handle("personal-remove",(id:unknown)=>personal.remove(id));
      handle("gallery-mode",(enabled:unknown,restart:unknown)=>galleryHost.mode(z.boolean().optional().parse(enabled),restart===true));
 handle("gallery-sources", () => gallery.sources());
      handle("gallery-search", (input: unknown) =>
        gallery.search(gallerySearchInput.parse(input)),
      );
      handle("gallery-cancel", (requestId: unknown) =>
        gallery.cancel(z.string().min(1).max(120).parse(requestId)),
      );
      handle("gallery-import", (key: unknown, sample:unknown) =>
        gallery.import(galleryKey.parse(key),sample===true),
      );
      handle("gallery-suggest", (input: unknown) =>
        gallery.suggest(gallerySuggestInput.parse(input)),
      );
      handle("import", async (paths: unknown) => {
        const files =
          paths === undefined
            ? (
                await dialog.showOpenDialog(win!, {
                  title: "导入图片 · 保留原文件",
                  properties: ["openFile", "multiSelections"],
                  filters: [
                    {
                      name: "图片",
                      extensions: [
                        "png",
                        "jpg",
                        "jpeg",
                        "webp",
                        "gif",
                        "tif",
                        "tiff",
                        "avif",
                        "bmp",
                      ],
                    },
                  ],
                })
              ).filePaths
            : z.array(z.string().max(32768)).max(20000).parse(paths);
        return registry.importFiles(files);
      });
      handle("folder-start", async (projectId: unknown, paths: unknown) => {
        const id = z.string().min(1).max(100).parse(projectId);
        const roots =
          paths === undefined
            ? (
                await dialog.showOpenDialog(win!, {
                  title: "导入文件夹 · 包含所有子目录 · 原图只读",
                  properties: ["openDirectory", "multiSelections"],
                })
              ).filePaths
            : z.array(z.string().min(1).max(32768)).max(30).parse(paths);
        return roots.length ? folderImports.start(id, roots) : null;
      });
      handle("folder-status", (projectId: unknown) =>
        folderImports.status(z.string().min(1).max(100).parse(projectId)),
      );
      handle("folder-pause", () => folderImports.pause());
      handle("object-catalog", () => objects.catalog());
      handle("object-materialize", (key: unknown) =>
        objects.materialize(
          z
            .string()
            .regex(/^[a-f0-9]{32}$/)
            .parse(key),
        ),
      );
      handle("object-add-library", async (file: unknown) => {
        const selected =
          file === undefined
            ? (
                await dialog.showOpenDialog(win!, {
                  title: "连接外部物件库 · 清单与图片只读引用",
                  properties: ["openFile"],
                  filters: [{ name: "TK 物件库清单", extensions: ["json"] }],
                })
              ).filePaths[0]
            : z.string().min(1).max(32768).parse(file);
        return selected ? objects.add(selected) : null;
      });
      handle("folder-cancel", (id: unknown) =>
        folderImports.cancel(z.string().uuid().parse(id)),
      );
      handle("folder-resume", (id: unknown) =>
        folderImports.resume(z.string().uuid().parse(id)),
      );
      handle("folder-page", async (id: unknown, offset: unknown, folderOffset: unknown) => {
        const result = await folderImports.page(
          z.string().uuid().parse(id),
          z.number().int().min(0).max(20000).parse(offset),
          z.number().int().min(0).max(100000).optional().parse(folderOffset),
        );
        for (const a of result.assets)
          if (!registry.entries.has(a.id)) {
            // Restore a checkpoint's immutable source identity; changed files stay offline.
            await registry.register(a.path, a).catch(() => {});
          }
        return result;
      });
      handle("lora-library", () => loras.library());
      const briefSchema=z.string().trim().min(1).max(4000)
      handle("ai-draft-layout",async(raw:unknown,input:unknown)=>{
        const p=projectSchema.parse(raw),brief=briefSchema.parse(input)
        const cards=(await personal.list()).map(({card})=>card).filter(c=>c.categories.includes("角色")&&brief.includes(c.name))
        const tags=await characters.mentioned(brief,cards)
        return ai.draftLayout(p,brief,tags.slice(0,20))
      })
      handle("ai-decompose-regions",(p:unknown,id:unknown,i:unknown)=>ai.decomposeImageRegions(projectSchema.parse(p),z.string().min(1).max(100).parse(id),z.string().max(4000).optional().parse(i)))
      handle("ai-config", () => ai.config());
      handle("lora-preview-file", async (id: unknown) => {
        const key = z
          .string()
          .regex(/^[a-f0-9]{32}$/)
          .parse(id);
        const result = await dialog.showOpenDialog(win!, {
          title: "选择此 LoRA 的预览图片（复制到 Canvas）",
          properties: ["openFile"],
          filters: [
            {
              name: "图片",
              extensions: ["png", "jpg", "jpeg", "webp", "gif", "avif"],
            },
          ],
        });
        return result.canceled
          ? null
          : loras.setPreview(key, result.filePaths[0]);
      });
      handle("agent-publish", (p: unknown, ids: unknown, focus:unknown) =>
        agent.publish(
          projectSchema.parse(p),
          z.array(z.string().max(100)).max(20000).parse(ids),z.object({boardId:z.string().optional(),groupId:z.string().optional()}).optional().parse(focus),
        ),
      );
      handle("agent-status", () => agent.status());
      handle("agent-start", () => agent.start());
      handle("agent-stop", () => agent.stop());
      handle("agent-copy", async () => {
        await clipboard.write([
          new ClipboardItem({ "text/plain": agent.credentials() }),
        ]);
      });
      handle("agent-plans", () => agent.plans());
      handle("agent-policy", () => agent.policy());
      handle("agent-set-policy", (patch: unknown) =>
        agent.setPolicy(agentPolicyPatch.parse(patch)),
      );
      handle("agent-mcp", () => {
        agent.credentials()
        // 打包后 mcp/ 与 runtime/ 都在 resources 下；开发时用项目根目录。
        const base = app.isPackaged ? process.resourcesPath : process.cwd(),
          command = path.join(base, "runtime", "python.exe"),
          args = ["-I", "-B", path.join(base, "mcp", "canvas_mcp.py")],
          env = { TK_CANVAS_DATA: dataRoot };
        // Windows 路径在 JSON/YAML 片段里统一用正斜杠，避免转义歧义。
        const slash = (value: string) =>
          value.split(String.fromCharCode(92)).join("/");
        return {
          command,
          args,
          env,
          json: JSON.stringify(
            { mcpServers: { "tk-prompt-canvas": { command, args, env } } },
            null,
            2,
          ),
          dsh: [
            "    - insert:",
            "        - id: mcp-tk-prompt-canvas",
            "          name: '@deepseek-ai/dsh-mcp-client'",
            "          config:",
            "            serverName: tk-prompt-canvas",
            "            transport: stdio",
            `            command: '${slash(command)}'`,
            "            args:",
            ...args.map((v) => `              - '${slash(v)}'`),
            "            env:",
            `              TK_CANVAS_DATA: '${slash(dataRoot).replaceAll("'","''")}'`,
            "            toolCallTimeoutMs: 120000",
          ].join("\n"),
        };
      });
      handle("agent-capabilities", () => agent.capabilities());
      handle("agent-audit", (limit: unknown) =>
        agent.audits(
          limit === undefined
            ? 30
            : z.number().int().min(1).max(100).parse(limit),
        ),
      );
      handle("agent-snapshot", (maxEdge: unknown) =>
        agent.snapshotPng(
          maxEdge === undefined ? 1024 : z.number().int().parse(maxEdge),
        ),
      );
      handle("agent-respond", (id: unknown, result: unknown) =>
        agentWindow.respond(
          z.string().uuid().parse(id),
          agentResponse.parse(result),
        ),
      );
      handle("agent-natural", (task: unknown) =>
        agent.natural(z.string().min(1).max(10000).parse(task)),
      );
      handle("agent-review", (id: unknown, p: unknown) =>
        agent.review(z.string().uuid().parse(id), projectSchema.parse(p)),
      );
      handle("agent-decide", (id: unknown, status: unknown, rev: unknown) =>
        agent.decide(
          z.string().uuid().parse(id),
          z.enum(["applied", "rejected"]).parse(status),
          rev === undefined ? undefined : z.string().max(200).parse(rev),
        ),
      );
      handle(
        "ai-save-config",
        (config: unknown, key: unknown, collection: unknown) => {
          if (collection !== undefined) {
            const field = aiPresetCollectionSchema.parse(collection);
            const value = aiConfigSchema.shape[field]
              .unwrap()
              .parse(z.object({ [field]: z.unknown() }).parse(config)[field]);
            return ai.updateConfig((saved) => ({ ...saved, [field]: value }));
          }
          return ai.saveConfig(
            config,
            key === undefined ? undefined : z.string().max(10000).parse(key),
          );
        },
      );
      handle("ai-choose-dir", async () => {
        const chosen = await dialog.showOpenDialog(win!, {
          title: "选择 WD14 ONNX + CSV 模型目录",
          properties: ["openDirectory"],
        });
        if (chosen.canceled) return null;
        return ai.updateConfig((config) => ({
          ...config,
          modelDirs: [...new Set([...config.modelDirs, ...chosen.filePaths])],
        }));
      });
      handle("ai-models", () => ai.models());
      handle("ai-catalog", () => ai.catalog());
      handle("ai-graph-skills", () => ai.graphSkills());
      handle("ai-skill-directory", async () => {
        const chosen = await dialog.showOpenDialog(win!, {
          title: "选择 SKILL.md 所在目录或包含多个 Skill 的目录",
          properties: ["openDirectory"],
        });
        if (chosen.canceled) return null;
        return ai.updateConfig((config) => ({
          ...config,
          graphSkillDirs: [
            ...new Set([...config.graphSkillDirs, ...chosen.filePaths]),
          ],
        }));
      });
      handle("ai-bridge-status", (url: unknown) =>
        ai.bridgeStatus(z.string().max(2000).parse(url)),
      );
      handle("ai-bridge-models", (provider: unknown, url: unknown) =>
        ai.bridgeModels(
          z.string().max(200).parse(provider),
          z.string().max(2000).parse(url),
        ),
      );
      handle("ai-test", (config: unknown, key: unknown) =>
        ai.test(config, z.string().max(2000).optional().parse(key)),
      );
      handle(
        "ai-start",
        (
          kind: unknown,
          p: unknown,
          ids: unknown,
          task: unknown,
          extra: unknown,
          options: unknown,
        ) =>
          ai.start(
            z.enum(["wd14", "vision", "create"]).parse(kind),
            projectSchema.parse(p),
            z.array(z.string().max(100)).max(20000).parse(ids),
            z.string().max(10000).parse(task),
            extra === undefined ? "" : z.string().max(10000).parse(extra),
            options,
          ),
      );
      handle("ai-jobs", () => ai.jobs());
      handle("ai-cancel", (id: unknown) =>
        ai.cancel(z.string().uuid().parse(id)),
      );
      handle("ai-unload", () => ai.stop());
      handle("prompt-graph-cancel-local",(projectId:unknown,id:unknown)=>ai.cancelLocalGraph(z.string().max(100).parse(projectId),z.string().max(100).parse(id)));
      handle("prompt-graph-card-tags",(p:unknown,g:unknown,f:unknown,fresh:unknown)=>ai.previewGraphCard(projectSchema.parse(p),z.string().min(1).max(100).parse(g),z.string().min(1).max(100).parse(f),z.boolean().optional().parse(fresh)??false));
      handle("prompt-graph-copy-request",(p:unknown,id:unknown)=>ai.runPromptGraphNode(projectSchema.parse(p),z.string().min(1).max(100).parse(id),false,true));
      handle("prompt-graph-run", (project: unknown, id: unknown, fresh:unknown) =>
        ai.runPromptGraphNode(
          projectSchema.parse(project),
          z.string().min(1).max(100).parse(id),z.boolean().optional().parse(fresh)??false,
        ),
      );
      handle("character-search", async (query: unknown, online: unknown) => {
        const name = z.string().trim().min(1).max(160).parse(query);
        return online === undefined || z.boolean().parse(online)
          ? characterResearch.search(name, (await ai.config()).bridgeUrl)
          : characters.search(name, false);
      });
      handle("character-browse", (options: unknown) =>
        characters.browse(characterBrowseSchema.parse(options), (query) =>
          characterResearch.danbooru(query),
        ),
      );
      handle("character-materialize", (key: unknown) =>
        characters.materialize(
          z
            .string()
            .regex(/^[a-f0-9]{32}$/)
            .parse(key),
        ),
      );
      handle("character-choose-library", async () => {
        const chosen = await dialog.showOpenDialog(win!, {
          title: "连接已有角色索引（只读）",
          properties: ["openFile"],
          filters: [{ name: "Anima 角色索引", extensions: ["json", "gz"] }],
        });
        return chosen.canceled ? null : characters.connect(chosen.filePaths[0]);
      });
      handle("stage-shelf",(op:unknown)=>serialize(()=>stageShelf(dataRoot,op)));
      handle("stage-parameters",async(raw:unknown)=>{
        const src=z.union([z.object({history:z.string().uuid()}),z.object({asset:z.string().min(1)}),z.object({file:z.literal(true)})]).parse(raw);
        const file="file" in src ? (await dialog.showOpenDialog(win!,{title:"读取 ComfyUI 出图参数",properties:["openFile"],filters:[{name:"ComfyUI PNG",extensions:["png"]}]})).filePaths[0] : "asset" in src ? await registry.original(src.asset):undefined;
        if(!file && !("history" in src))return null;
        const graph="history" in src?await generation.stageHistory(src.history):await pngStageGraph(file!);
        return stageFromGraph(graph,(await loras.library()).resources);
      });
      handle("gen-recent", () => generation.recent());
      handle("gen-workflows", () => generation.listWorkflows());
      handle("gen-load", (id: unknown) =>
        generation.workflow(
          z
            .string()
            .regex(/^[a-f0-9]{64}$/)
            .parse(id),
        ),
      );
      handle("gen-history", (id: unknown) =>
        generation.fromHistory(z.string().uuid().parse(id)),
      );
      handle("gen-import", async () => {
        const choice = await dialog.showOpenDialog(win!, {
          title: "导入 ComfyUI API 工作流 JSON",
          properties: ["openFile"],
          filters: [{ name: "API JSON", extensions: ["json"] }],
        });
        const file = choice.filePaths[0];
        if (!file) return null;
        if ((await fsp.stat(file)).size > 16 * 1024 * 1024)
          throw Error("工作流超过 16MB");
        const raw = JSON.parse(await fsp.readFile(file, "utf8"));
        if (raw.nodes || raw.version)
          throw Error(
            "这是画布格式工作流，请在 ComfyUI 开发模式导出 API JSON，或读取最近已运行的工作流。",
          );
        return generation.importGraph(raw.prompt || raw, path.basename(file));
      });
      handle("gen-preview", (p: unknown) =>
        generation.prepare(projectSchema.parse(p)),
      );
      handle("gen-frame",(id:unknown)=>generation.frame(z.string().uuid().parse(id)));
      handle("gen-submit", (id: unknown, p: unknown, preview:unknown) =>
        generation.submit(z.string().uuid().parse(id), projectSchema.parse(p),z.boolean().optional().parse(preview)),
      );
      handle("gen-jobs", () => generation.jobs());
      handle("gen-status", (id: unknown) =>
        generation.status(z.string().uuid().parse(id)),
      );
      handle("gen-cancel", (id: unknown) =>
        generation.cancel(z.string().uuid().parse(id)),
      );
      handle("gen-collect", (id: unknown) =>
        generation.collect(z.string().uuid().parse(id)),
      );
      handle("lora-info", (id: unknown) =>
        loras.info(
          z
            .string()
            .regex(/^[a-f0-9]{32}$/)
            .parse(id),
        ),
      );
      handle("lora-group-save", (group: unknown) =>
        serialize(() => loras.saveGroup(group)),
      );
      handle("lora-group-remove", (id: unknown) =>
        serialize(() => loras.removeGroup(z.string().max(100).parse(id))),
      );
      handle("comfy-url", (url: unknown) =>
        url === undefined
          ? loras.config().then((c) => c.comfyUrl)
          : serialize(() => loras.setUrl(z.string().max(200).parse(url))),
      );
      handle("open", async () => {
        await saveQueue;
        const result = await dialog.showOpenDialog(win!, {
          title: "打开 TK Prompt Canvas 项目",
          properties: ["openFile"],
          filters: [{ name: "TK Prompt Canvas", extensions: ["tkcanvas"] }],
        });
        if (result.canceled) return null;
        const project = readProject(result.filePaths[0]);
        currentFile = result.filePaths[0];
        writeProject(recovery, project);
        persistSession();
        return loaded(project);
      });
      handle("save", (raw: unknown, saveAs: unknown) =>
        serialize(async () => {
          const project = projectSchema.parse(raw);
          let file = currentFile;
          if (!file || saveAs === true) {
            const selected = await dialog.showSaveDialog(win!, {
              title: "保存画布项目",
              defaultPath: path.join(
                dataRoot,
                "projects",
                project.name.replace(/[<>:"/\\|?*]/g, "_") + ".tkcanvas",
              ),
              filters: [{ name: "TK Prompt Canvas", extensions: ["tkcanvas"] }],
            });
            if (selected.canceled || !selected.filePath) return null;
            file = selected.filePath;
          }
          writeProject(file, project);
          writeProject(recovery, project);
          currentFile = file;
          persistSession();
          return file;
        }),
      );
      handle("recover", (raw: unknown) =>
        serialize(() => {
          const project = projectSchema.parse(raw);
          writeProject(recovery, project);
          if (currentFile) writeProject(currentFile, project);
          persistSession();
        }),
      );
      handle("new", () =>
        serialize(() => {
          currentFile = null;
          persistSession();
        }),
      );
      handle("clip-write", async (raw: unknown, png: unknown) => {
        const scene = clipSchema.parse(raw);
        for (const a of scene.assets)
          if (!registry.entries.has(a.id)) throw Error("未注册的素材不能复制");
        const data: Record<string, string | Blob> = {
          [clipMime]: JSON.stringify(scene),
          "text/plain": `TK Prompt Canvas · ${scene.nodes.length} 个对象`,
        };
        if (png)
          data["image/png"] = new Blob([new Uint8Array(pngBuffer(png))], {
            type: "image/png",
          });
        await clipboard.write([new ClipboardItem(data)]);
      });
      handle("image-action", async (raw:unknown, op:unknown)=>{
        const id=z.string().max(100).parse(raw), action=z.enum(["copy","save","reveal"]).parse(op);
        const file=await registry.original(id);
        if(action==="reveal") shell.showItemInFolder(file);
        else if(action==="copy"){
          const png=await sharp(file,{limitInputPixels:64000000}).rotate().png().toBuffer();
          await clipboard.write([new ClipboardItem({"image/png":new Blob([new Uint8Array(png)],{type:"image/png"})})]);
        }else{
          const ext=path.extname(file).slice(1);
          const label=path.parse(registry.entries.get(id)!.asset.name).name.replace(/[<>:"/\\|?*]/g,"_");
          const dest=await dialog.showSaveDialog(win!,{title:"另存原图",defaultPath:label+"."+ext,filters:[{name:"原图",extensions:[ext]}]});
          if(dest.canceled||!dest.filePath)return false;
          if(path.extname(dest.filePath).toLowerCase()!=="."+ext.toLowerCase())throw Error("请保留原图格式 ."+ext);
          await fsp.copyFile(file,dest.filePath,fs.constants.COPYFILE_EXCL).catch(e=>{
            if(e.code==="EEXIST")throw Error("目标文件已存在，请换一个文件名");
            throw e;
          });
        }
        return true;
      });
      handle("clip-read", async () => {
        const items = await clipboard.read();
        for (const item of items)
          if (item.types.includes(clipMime)) {
            const raw = await (await item.getType(clipMime)).text();
            if (raw.length > 16 * 1024 * 1024) throw Error("对象剪贴板过大");
            const scene = clipSchema.parse(JSON.parse(raw));
            await registry.restore(scene.assets);
            return { scene };
          }
        for (const item of items)
          if (item.types.includes("text/uri-list")) {
            const list = await (await item.getType("text/uri-list")).text();
            const files = list
              .split(/\r?\n/)
              .filter((s) => s.startsWith("file:"))
              .map((v) => fileURLToPath(v));
            return { imported: await registry.importFiles(files) };
          }
        for (const item of items)
          for (const mime of ["image/png", "image/jpeg", "image/webp"] as const)
            if (item.types.includes(mime)) {
              const blob = await item.getType(mime);
              return {
                imported: await registry.fromPng(
                  Buffer.from(await blob.arrayBuffer()),
                ),
              };
            }
        return { text: await clipboard.readText() };
      });
      handle("copy-text", async (raw: unknown) =>
        clipboard.writeText(
          z
            .string()
            .max(8 * 1024 * 1024)
            .parse(raw),
        ),
      );
      handle("export", async (raw: unknown) => {
        const bytes = pngBuffer(raw),
          result = await dialog.showSaveDialog(win!, {
            title: "导出输出画布 PNG",
            filters: [{ name: "PNG", extensions: ["png"] }],
            defaultPath: "画布.png",
          });
        if (result.canceled || !result.filePath) return null;
        await fsp.writeFile(result.filePath, bytes);
        return result.filePath;
      });
      handle("reveal-data", () => shell.openPath(dataRoot));
      handle("export-json", async (name: unknown, content: unknown) => {
        const json = z
          .string()
          .max(16 * 1024 * 1024)
          .parse(content);
        JSON.parse(json);
        const safeName = path
          .basename(z.string().min(1).max(200).parse(name))
          .replace(/[<>:"/\\|?*]/g, "_");
        const chosen = await dialog.showSaveDialog(win!, {
          title: "导出 JSON",
          defaultPath: safeName + ".json",
          filters: [{ name: "JSON", extensions: ["json"] }],
        });
        if (chosen.canceled || !chosen.filePath) return null;
        await fsp.writeFile(chosen.filePath, json, "utf8");
        return chosen.filePath;
      });
      ipcMain.on("tk:window", (e, action) => {
        if (e.sender !== win?.webContents) return;
        if (action === "minimize" && !backgroundTest) win.minimize();
        if (action === "maximize" && !backgroundTest)
          win.isMaximized() ? win.unmaximize() : win.maximize();
        if (action === "close") win.close();
      });
      ipcMain.on("tk:close-ready", async (e) => {
        if (e.sender === win?.webContents) {
          try {
            await folderImports.pause();
            await ai.stop();
            await agent.stop();
            await updates.afterSave();
            allowClose = true;
            win.close();
          } catch (error) {
            updates.failedClose();
            closing = false;
            if (backgroundTest) console.error("任务检查点保存失败", error);
            else dialog.showErrorBox("任务检查点保存失败", String(error));
          }
        }
      });
      win.on("close", (e) => {
        if (allowClose) return;
        e.preventDefault();
        const phase = updates.action("status").phase;
        if (phase === "downloading" || phase === "extracting") {
          if (!backgroundTest) dialog.showMessageBox(win!, {message:"正在更新，请等待完成或在更新日志中取消下载。"});
          return;
        }
        if (!closing) {
          closing = true;
          win!.webContents.send("tk:closing");
        }
      });
      win.once("ready-to-show", () => {
        if (!backgroundTest) win?.show();
      });
      if (process.env.TK_CANVAS_DEV_URL)
        await win.loadURL(process.env.TK_CANVAS_DEV_URL);
      else await win.loadFile(path.join(appRoot, "dist/index.html"));
    })
    .catch((error) => {
      if (backgroundTest) console.error("TK Prompt Canvas 启动失败", error);
      else dialog.showErrorBox("TK Prompt Canvas 启动失败", String(error));
      app.exit(1);
    });
  ipcMain.on("tk:close-failed", (e) => {
    if (e.sender === win?.webContents) {
      updates.failedClose();
      closing = false;
    }
  });
  app.on("window-all-closed", () => app.quit());
}
