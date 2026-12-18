import { create } from "zustand";
import type { Project } from "../../shared/model";
import { GRAPH_SKILLS } from "../../shared/graph-prompt-options";
import { edgeSlot } from "../../shared/prompt-graph";
import {
  projectPuzzleWorkspace,
  type PuzzleBoard,
  type PuzzleGroup,
} from "./graph-puzzle";
import { slots, slotOf } from "./stage-materials";
import { useStore } from "./store";
import { displayName } from "../components/StudioTools";

export interface PromptHistoryRecord {
  id: string;
  projectId: string;
  createdAt: number;
  groupId: string;
  groupName: string;
  boardId: string;
  mainImageId: string | null;
  mainImageLabel: string;
  promptText: string;
  requirementText: string;
  source: "generate" | "regenerate" | "swap" | "manual";
  mode: string;
  modelLabel: string;
  wd14Enabled: boolean;
  slotSummary: { slot: string; names: string[] }[];
  starred: boolean;
  note?: string;
}
type Row = PromptHistoryRecord;
export const boardKey = (b: PuzzleBoard) =>
  b.asset?.id ?? "blank:" + b.imageNode.id;
export const imageKey = (r: Row) => r.mainImageId ?? "blank:" + r.boardId;
export const sameGroup = (r: Row, b: PuzzleBoard, g: PuzzleGroup) =>
  imageKey(r) === boardKey(b) && r.groupId === g.id;
export const useHistory = create<{
  project: string;
  rows: Row[];
  ready: boolean;
  revision: number;
}>(() => ({ project: "", rows: [], ready: false, revision: 0 }));
const table = "records",
  thumbs = "prompt_history_thumbs";
let opening: Promise<IDBDatabase> | undefined;
function database() {
  return (opening ??= new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open("tk-prompt-history", 1);
    r.onupgradeneeded = () => {
      r.result
        .createObjectStore(table, { keyPath: "id" })
        .createIndex("project", "projectId");
      r.result.createObjectStore(thumbs);
    };
    r.onerror = () => {
      opening = undefined;
      no(r.error);
    };
    r.onsuccess = () => ok(r.result);
  }));
}
function read<T>(req: IDBRequest<T>) {
  return new Promise<T>((ok, no) => {
    req.onsuccess = () => ok(req.result);
    req.onerror = () => no(req.error);
  });
}
function done(tx: IDBTransaction) {
  return new Promise<void>((ok, no) => {
    tx.oncomplete = () => ok();
    tx.onabort = () => no(tx.error);
  });
}
let queue = Promise.resolve();
function enqueue(fn: () => Promise<void>) {
  queue = queue.then(fn).catch((e) => {
    useStore
      .getState()
      .notify("提示词历史读写失败，请检查磁盘空间：" + String(e));
  });
}
async function list(project: string) {
  const db = await database();
  const rows: Row[] = await read(
    db.transaction(table).objectStore(table).index("project").getAll(project),
  );
  return rows.sort((a, b) => b.createdAt - a.createdAt);
}
export function loadHistory(project: string) {
  useHistory.setState({ project, rows: [], ready: false });
  enqueue(async () => {
    const rows = await list(project);
    if (useHistory.getState().project === project)
      useHistory.setState({ rows, ready: true });
  });
}
export async function coverOf(
  project: string,
  id: string,
): Promise<Blob | undefined> {
  return read(
    (await database())
      .transaction(thumbs)
      .objectStore(thumbs)
      .get([project, id]),
  );
}
const pending = new Set<string>();
async function ensureCover(project: string, id: string) {
  const key = JSON.stringify([project, id]);
  if (pending.has(key)) return;
  pending.add(key);
  try {
    if (await coverOf(project, id)) return;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = "tkasset://image/" + id;
    await img.decode();
    const canvas = new OffscreenCanvas(
      160,
      Math.max(1, Math.min(600, Math.round((160 * img.height) / img.width))),
    );
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await canvas.convertToBlob({
      type: "image/webp",
      quality: 0.72,
    });
    enqueue(async () => {
      if (!(await list(project)).some((r) => r.mainImageId === id)) return;
      const tx = (await database()).transaction(thumbs, "readwrite");
      tx.objectStore(thumbs).put(blob, [project, id]);
      await done(tx);
      useHistory.setState((s) => ({ revision: s.revision + 1 }));
    });
  } catch {
    useStore.getState().notify("历史已保存，暂时无法缓存主图封面");
  } finally {
    pending.delete(key);
  }
}
function change(project: string, edit: (rows: Row[]) => Row[]) {
  enqueue(async () => {
    const db = await database(),
      before = await list(project),
      rows = edit(before);
    const ids = new Set(rows.map((r) => r.id)),
      covers = new Set(rows.map((r) => r.mainImageId));
    const tx = db.transaction([table, thumbs], "readwrite"),
      store = tx.objectStore(table);
    const existing = new Map(before.map((r) => [r.id, r]));
    for (const r of rows) if (existing.get(r.id) !== r) store.put(r);
    for (const r of before)
      if (!ids.has(r.id)) {
        store.delete(r.id);
        if (r.mainImageId && !covers.has(r.mainImageId))
          tx.objectStore(thumbs).delete([project, r.mainImageId]);
      }
    await done(tx);
    if (useHistory.getState().project === project)
      useHistory.setState({ rows, ready: true });
    for (const r of rows)
      if (!existing.has(r.id) && r.mainImageId)
        void ensureCover(project, r.mainImageId);
  });
}
export function patchHistory(
  r: Row,
  patch: Partial<Pick<Row, "starred" | "note">>,
) {
  change(r.projectId, (rows) =>
    rows.map((x) => (x.id === r.id ? { ...x, ...patch } : x)),
  );
}
export function deleteHistory(project: string, ids: Set<string>) {
  change(project, (rows) => rows.filter((r) => !ids.has(r.id) || r.starred));
}
export function saveVersion(
  project: Project,
  b: PuzzleBoard,
  g: PuzzleGroup,
  text: string,
  source: Row["source"],
  model?: string,
) {
  if (!text.trim()) return;
  const options = g.node.promptOptions ?? project.workspace.graphPromptDefaults,
    skill = options?.skill;
  const summary = new Map<string, string[]>();
  for (const c of [...g.characters, ...g.references]) {
    if (c.disabled) continue;
    const slot = g.characters.some(
      (x) => x.edgeFrom === c.edgeFrom && x.edge === c.edge,
    )
      ? "角色"
      : slots[slotOf(edgeSlot(project.promptGraph, c.edge))];
    summary.set(slot, [
      ...(summary.get(slot) ?? []),
      displayName(c.label, "卡片"),
    ]);
  }
  const name = b.asset?.name;
  const row: Row = {
    projectId: project.id,
    id: crypto.randomUUID(),
    createdAt: Date.now(),
    boardId: b.imageNode.id,
    mainImageId: b.asset?.id ?? null,
    mainImageLabel: name
      ? displayName(
          name.replace(
            /^剪贴板[-_ ]+(\d{10,}).*/,
            "剪贴板 #" + name.match(/\d{10,}/)?.[0]?.slice(-4),
          ),
          "主图",
        )
      : b.imageNode.label || "空白创作",
    groupId: g.id,
    groupName: displayName(g.node.label, "方案"),
    promptText: text,
    requirementText: g.node.taskNote ?? "",
    source,
    mode:
      typeof skill === "object"
        ? skill.name
        : (GRAPH_SKILLS.find((s) => s.id === (skill ?? "caption"))?.name ??
          "自然语言"),
    modelLabel:
      model ||
      (source === "manual" ? "手动编辑" : options?.model || "未返回模型名"),
    wd14Enabled: options?.wd14 !== false,
    slotSummary: [...summary].map(([slot, names]) => ({ slot, names })),
    starred: false,
  };
  change(project.id, (rows) => {
    if (
      source === "manual" &&
      rows.some((r) => sameGroup(r, b, g) && r.promptText === text)
    )
      return rows;
    row.createdAt = Math.max(row.createdAt, (rows[0]?.createdAt ?? 0) + 1);
    const limit = Number(localStorage.getItem("tk-history-limit") ?? 500);
    let kept = 0;
    return [row, ...rows].filter((r) => !limit || r.starred || ++kept <= limit);
  });
}
export function generatedVersion(
  project: Project,
  id: string,
  text: string,
  model?: string,
) {
  const board = projectPuzzleWorkspace(project).boards.find((b) =>
    b.groups.some((g) => g.id === id),
  );
  const g = board?.groups.find((x) => x.id === id);
  if (board && g)
    saveVersion(
      project,
      board,
      g,
      text,
      g.node.kind === "transform" && g.node.role === "replacement"
        ? "swap"
        : g.node.result
          ? "regenerate"
          : "generate",
      model,
    );
}
