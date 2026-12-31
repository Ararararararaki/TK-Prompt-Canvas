import type { Material, Asset, Crop, Project } from "./model";
import type { GraphInferenceReply } from "./prompt-graph";
import type { ImportSummary, ImportPage } from "./imports";
import type { LoraGroup, LoraLibrary, LoraResource } from "./loras";
import type {
  Workflow,
  GenerationPreview,
  GenerationJob,
  WorkflowListEntry,
  RecentWorkflow,
} from "./workflows";
import type {
  AiBridge,
  AiCatalog,
  AiConfig,
  AiConnectionTest,
  AiJob,
  AiModel,
  AiPresetCollection,
  AiStartOptions,
} from "./ai";
import type { AgentPlan, AgentStatus } from "./agent";
import type { AgentAudit, AgentCapabilities, AgentPolicy } from "./agent";
import type { ObjectCatalog } from "./objects";
import type {
  GalleryFilters,
  GalleryPage,
  GallerySource,
  GallerySuggestion,
} from "./gallery";
import type {
  CharacterSearch,
  CharacterBrowse,
  CharacterPage,
  CharacterPlacement,
} from "./characters";
export type AgentRequest = {
  id: string;
  kind: "export" | "apply";
  payload: unknown;
};
export type Loaded = {
  project: Project | null;
  file: string | null;
  missing: string[];
  changed: string[];
  dataRoot: string;
  warnings?: string[];
};
export type Imported = { assets: Asset[]; errors: string[] };
export type ClipboardScene = {
  format: "tk-canvas/1";
  nodes: Project["nodes"];
  assets: Asset[];
  entities: Project["entities"];
  regions?: Project["regions"];
};
export type ClipboardResult =
  { scene: ClipboardScene } | { imported: Imported } | { text: string };
export interface DesktopBridge {
  isTest: boolean;
  bootstrap(): Promise<Loaded>;
  importImages(paths?: string[]): Promise<Imported>;
  importWebImages(urls: string[]): Promise<Imported>;
  assetSaveCopy(assetId: string, crop?: Crop, name?: string): Promise<Asset>;
  illustrations(): Promise<{card:Material;assets:Asset[]}[]>;
  personalMaterials(): Promise<{card:Material;assets:Asset[]}[]>;
  importPersonalMaterial(card:Material & { characterThumb?: string }): Promise<boolean>;
  savePersonalMaterial(card:Material): Promise<void>;
  removePersonalMaterial(id:string): Promise<void>;
  galleryMode(enabled?:boolean,restart?:boolean):Promise<{enabled:boolean;running:boolean}>;
  gallerySources(): Promise<GallerySource[]>;
  gallerySearch(input: {
    source: string;
    query: string;
    cursor?: string | null;
    filters?: GalleryFilters;
    preferCache?: boolean;
    requestId?: string;
  }): Promise<GalleryPage>;
  galleryCancel(requestId: string): Promise<boolean>;
  galleryImport(key: string, sample?:boolean): Promise<Asset>;
  gallerySuggest(input: {
    source: string;
    query: string;
    charactersOnly?: boolean;
  }): Promise<GallerySuggestion[]>;
  importFolders(
    projectId: string,
    paths?: string[],
  ): Promise<ImportSummary | null>;
  folderStatus(projectId: string): Promise<ImportSummary | null>;
  folderPause(): Promise<ImportSummary | null>;
  folderCancel(id: string): Promise<ImportSummary | null>;
  folderResume(id: string): Promise<ImportSummary | null>;
  folderPage(id: string, offset: number, folderOffset?: number): Promise<ImportPage>;
  objectCatalog(): Promise<ObjectCatalog>;
  objectAddLibrary(file?: string): Promise<ObjectCatalog | null>;
  objectMaterialize(key: string): Promise<Asset>;
  loraLibrary(): Promise<LoraLibrary>;
  loraInfo(id: string): Promise<LoraResource>;
  loraChoosePreview(id: string): Promise<LoraResource | null>;
  loraSaveGroup(group: LoraGroup): Promise<LoraGroup>;
  loraRemoveGroup(id: string): Promise<void>;
  comfyUrl(url?: string): Promise<string>;
  aiDraftLayout(project:Project,brief:string):Promise<import("./layout-draft").LayoutResponse>;
  aiDecomposeRegions(project:Project,nodeId:string,instruction?:string):Promise<import("./layout-draft").LayoutResponse>;
  aiConfig(): Promise<AiConfig>;
  aiSaveConfig(
    config: AiConfig,
    key?: string,
    presetCollection?: AiPresetCollection,
  ): Promise<AiConfig>;
  aiChooseModelDirectory(): Promise<AiConfig | null>;
  aiModels(): Promise<AiModel[]>;
  aiCatalog(): Promise<AiCatalog>;
  aiGraphSkills(): Promise<
    import("./graph-prompt-options").GraphSkillCatalogEntry[]
  >;
  aiChooseSkillDirectory(): Promise<AiConfig | null>;
  aiBridgeStatus(url: string): Promise<AiBridge>;
  aiBridgeModels(
    provider: string,
    url: string,
  ): Promise<{
    models: { id: string; name: string }[];
  }>;
  aiTest(config: AiConfig, key?: string): Promise<AiConnectionTest>;
  aiStart(
    kind: "wd14" | "vision" | "create",
    project: Project,
    ids: string[],
    task: string,
    extra?: string,
    options?: AiStartOptions,
  ): Promise<AiJob>;
  aiJobs(): Promise<AiJob[]>;
  aiCancel(id: string): Promise<void>;
  aiUnload(): Promise<void>;
  promptGraphRun(project: Project, id: string, freshTags?:boolean): Promise<GraphInferenceReply>;
  promptGraphCopyRequest(project:Project,id:string):Promise<{text:string;images:number;wdImages:number;missingWd:number[]}>;
  promptGraphCardTags(project:Project,groupId:string,fromId:string,freshTags?:boolean):Promise<import("./oc-card-tags").CardTagPreview>;
  promptGraphCancelLocal(projectId:string,id:string):Promise<boolean>;
  characterSearch(query: string, online?: boolean): Promise<CharacterSearch>;
  characterBrowse(options: Partial<CharacterBrowse>): Promise<CharacterPage>;
  characterMaterialize(key: string): Promise<CharacterPlacement>;
  characterChooseLibrary(): Promise<string | null>;
  agentPublish(project: Project, selection: string[],focus?:import("./agent/stage").Focus): Promise<AgentStatus>;
  agentStatus(): Promise<AgentStatus>;
  agentStart(): Promise<AgentStatus>;
  agentStop(): Promise<AgentStatus>;
  agentCopyConnection(): Promise<void>;
  agentPlans(): Promise<AgentPlan[]>;
  agentNatural(task: string): Promise<AgentPlan>;
  agentReview(id: string, project: Project): Promise<AgentPlan>;
  agentDecide(
    id: string,
    status: "applied" | "rejected",
    appliedRevision?: string,
  ): Promise<AgentPlan>;
  agentPolicy(): Promise<AgentPolicy & { direct: boolean; bridge: boolean }>;
  agentSetPolicy(
    patch: Partial<AgentPolicy>,
  ): Promise<AgentPolicy & { direct: boolean; bridge: boolean }>;
  agentCapabilities(): Promise<AgentCapabilities>;
  agentAudit(limit?: number): Promise<AgentAudit[]>;
  agentSnapshot(
    maxEdge?: number,
  ): Promise<{ png: string; width: number; height: number; mime: string }>;
  /** 主进程 → 渲染进程的 Agent 请求（导出画面 / 应用命令）。 */
  onAgentRequest(handler: (request: AgentRequest) => void): () => void;
  agentRespond(
    id: string,
    result: { ok: boolean; value?: unknown; error?: string },
  ): Promise<{ accepted: boolean }>;
  stageShelf(action:import('./stage-reference').StageAction):Promise<import('./stage-reference').StageShelf>;
  stageParameters(source:import("./stage-reference").StageSource):Promise<import("./stage-generation").StageSettings|null>;
  generationRecent(): Promise<RecentWorkflow[]>;
  generationWorkflows(): Promise<WorkflowListEntry[]>;
  generationLoad(id: string): Promise<Workflow>;
  generationImport(): Promise<Workflow | null>;
  generationFromHistory(id: string): Promise<Workflow>;
  generationPreview(project: Project): Promise<GenerationPreview>;
  generationFrame(id:string):Promise<import("./workflows").SamplingFrame>;
  generationSubmit(id: string, project: Project, preview?:boolean): Promise<GenerationJob>;
  generationJobs(): Promise<GenerationJob[]>;
  generationStatus(id: string): Promise<GenerationJob>;
  generationCancel(id: string): Promise<GenerationJob>;
  generationCollect(id: string): Promise<Imported>;
  openProject(): Promise<Loaded | null>;
  saveProject(project: Project, saveAs?: boolean): Promise<string | null>;
  recover(project: Project): Promise<void>;
  newProject(): Promise<void>;
  writeClipboard(scene: ClipboardScene, png?: string): Promise<void>;
  readClipboard(): Promise<ClipboardResult>;
  imageAction(id:string,action:"copy"|"save"|"reveal"):Promise<boolean>;
  copyText(text: string): Promise<void>;
  agentMcp(): Promise<{
    command: string;
    args: string[];
    env: Record<string, string>;
    json: string;
    dsh: string;
  }>;
  exportImage(png: string): Promise<string | null>;
  exportJson(name: string, json: string): Promise<string | null>;
  revealData(): Promise<void>;
  windowAction(action: "minimize" | "maximize" | "close"): void;
  update(action: "status" | "check" | "install" | "cancel"): Promise<UpdateStatus>;
  onClosing(callback: () => Promise<void>): () => void;
  filePaths(files: File[]): string[];
}
export interface UpdateStatus {
  phase: "idle" | "checking" | "latest" | "available" | "downloading" | "extracting" | "closing" | "error";
  message: string;
  progress?: number;
  version?: string;
  notes?: string;
  portable: boolean;
}
declare global {
  interface Window {
    desktop: DesktopBridge;
    __canvasRead?: () => {
      project: Project;
      selection: string[];
      editing: string | null;
      ready: boolean;
    };
  }
}
