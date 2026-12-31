import { contextBridge, ipcRenderer, webUtils } from "electron";
import type { DesktopBridge } from "../shared/bridge";
const call = (name: string, ...args: unknown[]) =>
  ipcRenderer.invoke("tk:" + name, ...args);
const bridge: DesktopBridge = {
  update: (action) => call("update", action),
  isTest: process.argv.includes("--tk-e2e"),
  bootstrap: () => call("bootstrap"),
  importImages: (paths) => call("import", paths),
  importWebImages: (urls) => call("import-web-images", urls),
  assetSaveCopy: (assetId, crop, name) =>
    call("asset-save-copy", assetId, crop, name),
  illustrations:()=>call("illustrations"),
  personalMaterials:()=>call("personal-list"),
  importPersonalMaterial:card=>call("personal-import",card),
  savePersonalMaterial:card=>call("personal-save",card),
  removePersonalMaterial:id=>call("personal-remove",id),
  galleryMode:(enabled,restart)=>call("gallery-mode",enabled,restart),
  gallerySources: () => call("gallery-sources"),
  gallerySearch: (input) => call("gallery-search", input),
  galleryCancel: (requestId) => call("gallery-cancel", requestId),
  galleryImport: (key,sample) => call("gallery-import", key,sample),
  gallerySuggest: (input) => call("gallery-suggest", input),
  importFolders: (projectId, paths) => call("folder-start", projectId, paths),
  folderStatus: (projectId) => call("folder-status", projectId),
  folderPause: () => call("folder-pause"),
  folderCancel: (id) => call("folder-cancel", id),
  folderResume: (id) => call("folder-resume", id),
  folderPage: (id, offset, folderOffset) => call("folder-page", id, offset, folderOffset),
  objectCatalog: () => call("object-catalog"),
  objectAddLibrary: (file) => call("object-add-library", file),
  objectMaterialize: (key) => call("object-materialize", key),
  loraLibrary: () => call("lora-library"),
  loraInfo: (id) => call("lora-info", id),
  loraChoosePreview: (id) => call("lora-preview-file", id),
  loraSaveGroup: (group) => call("lora-group-save", group),
  loraRemoveGroup: (id) => call("lora-group-remove", id),
  comfyUrl: (url) => call("comfy-url", url),
  aiDraftLayout:(p,b)=>call("ai-draft-layout",p,b),
  aiDecomposeRegions:(p,id,i)=>call("ai-decompose-regions",p,id,i),
  aiConfig: () => call("ai-config"),
  aiSaveConfig: (config, key, collection) =>
    call("ai-save-config", config, key, collection),
  aiChooseModelDirectory: () => call("ai-choose-dir"),
  aiModels: () => call("ai-models"),
  aiCatalog: () => call("ai-catalog"),
  aiGraphSkills: () => call("ai-graph-skills"),
  aiChooseSkillDirectory: () => call("ai-skill-directory"),
  aiBridgeStatus: (url) => call("ai-bridge-status", url),
  aiBridgeModels: (provider, url) => call("ai-bridge-models", provider, url),
  aiTest: (config, key) => call("ai-test", config, key),
  aiStart: (kind, p, ids, task, extra, options) =>
    call("ai-start", kind, p, ids, task, extra, options),
  aiJobs: () => call("ai-jobs"),
  aiCancel: (id) => call("ai-cancel", id),
  aiUnload: () => call("ai-unload"),
  promptGraphCardTags:(project,groupId,fromId,freshTags)=>call("prompt-graph-card-tags",project,groupId,fromId,freshTags),
  promptGraphRun: (project, id, freshTags) => call("prompt-graph-run", project, id, freshTags),
  promptGraphCopyRequest:(project,id)=>call("prompt-graph-copy-request",project,id),
  promptGraphCancelLocal: (projectId,id)=>call("prompt-graph-cancel-local",projectId,id),
  characterSearch: (query, online) => call("character-search", query, online),
  characterBrowse: (options) => call("character-browse", options),
  characterMaterialize: (key) => call("character-materialize", key),
  characterChooseLibrary: () => call("character-choose-library"),
  agentPublish: (p, ids,focus) => call("agent-publish", p, ids,focus),
  agentStatus: () => call("agent-status"),
  agentStart: () => call("agent-start"),
  agentStop: () => call("agent-stop"),
  agentCopyConnection: () => call("agent-copy"),
  agentPlans: () => call("agent-plans"),
  agentNatural: (task) => call("agent-natural", task),
  agentReview: (id, p) => call("agent-review", id, p),
  agentDecide: (id, status, rev) => call("agent-decide", id, status, rev),
  agentPolicy: () => call("agent-policy"),
  agentSetPolicy: (patch) => call("agent-set-policy", patch),
  agentCapabilities: () => call("agent-capabilities"),
  agentAudit: (limit) => call("agent-audit", limit),
  agentSnapshot: (maxEdge) => call("agent-snapshot", maxEdge),
  agentMcp: () => call("agent-mcp"),
  onAgentRequest: (handler) => {
    const listener = (_event: unknown, request: unknown) =>
      handler(request as never);
    ipcRenderer.on("tk:agent-request", listener);
    return () =>
      ipcRenderer.removeListener("tk:agent-request", listener as never);
  },
  agentRespond: (id, result) => call("agent-respond", id, result),
  stageShelf: (action)=>call('stage-shelf',action),
  stageParameters: (source)=>call("stage-parameters",source),
  generationRecent: () => call("gen-recent"),
  generationWorkflows: () => call("gen-workflows"),
  generationLoad: (id) => call("gen-load", id),
  generationImport: () => call("gen-import"),
  generationFromHistory: (id) => call("gen-history", id),
  generationPreview: (p) => call("gen-preview", p),
  generationFrame: id=>call("gen-frame",id),
  generationSubmit: (id, p,preview) => call("gen-submit", id, p,preview),
  generationJobs: () => call("gen-jobs"),
  generationStatus: (id) => call("gen-status", id),
  generationCancel: (id) => call("gen-cancel", id),
  generationCollect: (id) => call("gen-collect", id),
  openProject: () => call("open"),
  saveProject: (project, saveAs) => call("save", project, saveAs),
  recover: (project) => call("recover", project),
  newProject: () => call("new"),
  writeClipboard: (scene, png) => call("clip-write", scene, png),
  readClipboard: () => call("clip-read"),
  imageAction: (id,action)=>call("image-action",id,action),
  copyText: (text) => call("copy-text", text),
  exportImage: (png) => call("export", png),
  exportJson: (name, json) => call("export-json", name, json),
  revealData: () => call("reveal-data"),
  filePaths: (files) =>
    files.map((file) => webUtils.getPathForFile(file)).filter(Boolean),
  windowAction: (action) => ipcRenderer.send("tk:window", action),
  onClosing: (callback) => {
    const listener = async () => {
      try {
        await callback();
        ipcRenderer.send("tk:close-ready");
      } catch {
        // Renderer displays the error. Permit another close after it is fixed.
        ipcRenderer.send("tk:close-failed");
      }
    };
    ipcRenderer.on("tk:closing", listener);
    return () => ipcRenderer.removeListener("tk:closing", listener);
  },
};
contextBridge.exposeInMainWorld("desktop", bridge);
