import type { Asset, Crop, Project } from "../../shared/model";
import {newProjectWithSkill} from "./graph-prompt-prefs";
import { isLibraryAsset, makeNode, uid } from "../../shared/model";
import { nodeFromAsset } from "../../shared/scene/assets";
import { characterPrompt } from "../../shared/characters";
import { regionIds } from "../../shared/scene/regions";
import type { ClipboardScene, Imported } from "../../shared/bridge";
import { useAssetPreferences } from "./asset-preferences";
import { useStore } from "./store";
import { arrangeSceneNodes, visibleSceneBox } from "./scene-placement";
import {
  addGraphCharacterReference,
  addGraphImageReferences,
  requestGraphImageReferences,
  addGraphTextReference,
  isWorkflowView,
} from "./workbench-view";
import {
  descendants,
  roots,
  worldMatrix,
  decompose,
  type Point,
} from "../../shared/scene/geometry";
export const canvasApi: {
  copySelection?: () => string | undefined;
  exportOutput?: () => Promise<string>;
} = {};
let pasteCount = 0;
let clipboardOperation: Promise<unknown> = Promise.resolve();
export function navigate(
  mode: "fit" | "selection" | "all" | "actual" | "in" | "out",
) {
  window.dispatchEvent(new CustomEvent("canvas:navigate", { detail: mode }));
}
export function addImported(
  result: Imported,
  at?: Point,
  workflow?: boolean,
  offerPurpose = true,
  forceLibrary = false,
) {
  const s = useStore.getState();
  if (result.errors.length) s.notify(result.errors.join("\n"));
  if (!result.assets.length) return;
  if (workflow ?? isWorkflowView(s.project)) {
    if (offerPurpose)
      requestGraphImageReferences(result.assets, at, forceLibrary);
    else addGraphImageReferences(result.assets, at, undefined, forceLibrary);
    return;
  }
  const archive =
    forceLibrary || useAssetPreferences.getState().autoArchiveNodeImages;
  const existing = new Map(s.project.assets.map((asset) => [asset.id, asset]));
  const added = new Map<string, Asset>();
  const templates = result.assets.map((raw) => {
    const found = existing.get(raw.id);
    const asset =
      found ??
      added.get(raw.id) ??
      (archive ? raw : { ...raw, inLibrary: false });
    if (!found) added.set(asset.id, asset);
    else if (forceLibrary && found.inLibrary === false)
      added.set(asset.id, { ...found, inLibrary: undefined });
    return nodeFromAsset(asset);
  });
  const nodes = arrangeSceneNodes(
    s.project,
    templates,
    visibleSceneBox(s.project),
    at,
  );
  s.command({ kind: "add", assets: [...added.values()], nodes });
}
export function isPartialCrop(crop?: Crop) {
  return (
    !!crop &&
    (crop[0] > 0.0005 ||
      crop[1] > 0.0005 ||
      crop[2] < 0.9995 ||
      crop[3] < 0.9995)
  );
}
export function saveAssetsToLibrary(assetIds: string[]) {
  const unique = [...new Set(assetIds)];
  if (!unique.length) return false;
  const state = useStore.getState();
  const pending = unique.filter((id) => {
    const asset = state.project.assets.find((item) => item.id === id);
    return asset && !isLibraryAsset(asset);
  });
  if (!pending.length) {
    state.notify("所选图片已在项目素材中");
    return true;
  }
  const ok = state.command({
    kind: "asset-library",
    ids: pending,
    inLibrary: true,
  });
  if (ok)
    state.notify(
      pending.length === 1
        ? "已存入项目素材"
        : `已将 ${pending.length} 张节点图片存入项目素材`,
    );
  return ok;
}
export function archiveAssetsOnly(assets: Asset[]) {
  const state = useStore.getState();
  const normalized = assets.map((asset) =>
    asset.inLibrary === false ? { ...asset, inLibrary: undefined } : asset,
  );
  if (!normalized.length) return false;
  const existing = new Map(state.project.assets.map((a) => [a.id, a]));
  const needed = normalized.filter((a) => {
    const old = existing.get(a.id);
    return !old || old.inLibrary === false;
  });
  if (!needed.length) {
    state.notify("这些图片已在项目素材中");
    return true;
  }
  const ok = state.command({ kind: "add", assets: needed, nodes: [] });
  if (ok)
    state.notify(
      needed.length === 1
        ? "已存入项目素材"
        : `已将 ${needed.length} 张图片存入项目素材`,
    );
  return ok;
}
export async function saveNodeImageToLibrary(
  assetId: string,
  options: { crop?: Crop; name?: string; forceCopy?: boolean } = {},
) {
  const state = useStore.getState();
  const projectId = state.project.id;
  const asset = state.project.assets.find((item) => item.id === assetId);
  if (!asset) {
    state.notify("该节点图片已不可用");
    return null;
  }
  const needsCopy = options.forceCopy || isPartialCrop(options.crop);
  if (!needsCopy) {
    if (!isLibraryAsset(asset)) {
      if (saveAssetsToLibrary([asset.id])) return asset;
      return null;
    }
    state.notify("该图片已在项目素材中");
    locateAssetInLibrary(asset.id);
    return asset;
  }
  try {
    const created = await window.desktop.assetSaveCopy(
      asset.id,
      options.crop,
      options.name || asset.name,
    );
    const latest = useStore.getState();
    if (latest.project.id !== projectId) return null;
    if (latest.command({ kind: "add", assets: [created], nodes: [] })) {
      latest.notify(
        isPartialCrop(options.crop)
          ? `已将裁切区域存入项目素材：${created.name}`
          : `已另存为独立素材：${created.name}`,
      );
      return created;
    }
    return null;
  } catch (error) {
    useStore
      .getState()
      .notify(
        (error instanceof Error ? error.message : String(error)).replace(
          /^Error invoking remote method '[^']+': (?:Error: )?/,
          "",
        ),
      );
    return null;
  }
}
export function locateAssetInLibrary(assetId: string) {
  const state = useStore.getState();
  if (!state.project.workspace.left) state.workspace({ left: 280 });
  window.dispatchEvent(
    new CustomEvent("assets:locate", { detail: { assetId } }),
  );
}
export function readDraggedAssetIds(data: DataTransfer): string[] {
  const rawList = data.getData("application/x-tk-assets");
  if (rawList) {
    try {
      const parsed = JSON.parse(rawList);
      if (Array.isArray(parsed)) {
        const ids = parsed.filter((v): v is string => typeof v === "string");
        if (ids.length) return [...new Set(ids)];
      }
    } catch {}
  }
  const single = data.getData("application/x-tk-asset");
  return single ? [single] : [];
}
export async function importImages(
  paths?: string[],
  at?: Point,
  forceLibrary = false,
) {
  const s = useStore.getState();
  useStore.setState({ busy: true });
  try {
    const result = await window.desktop.importImages(paths);
    if (useStore.getState().project.id === s.project.id)
      addImported(result, at, undefined, true, forceLibrary);
  } catch (e) {
    s.notify(String(e));
  } finally {
    useStore.setState({ busy: false });
  }
}
export async function placeObject(key: string, at?: Point) {
  const projectId = useStore.getState().project.id;
  try {
    const raw = await window.desktop.objectMaterialize(key),
      s = useStore.getState();
    if (s.project.id !== projectId) return;
    const asset = s.project.assets.find((a) => a.id === raw.id) ?? raw;
    addImported({ assets: [asset], errors: [] }, at);
  } catch (e) {
    useStore.getState().notify(String(e));
  }
}
export async function placeCharacter(key: string, at?: Point) {
  const projectId = useStore.getState().project.id;
  try {
    const result = await window.desktop.characterMaterialize(key),
      s = useStore.getState();
    if (s.project.id !== projectId) return;
    if (isWorkflowView(s.project)) {
      addGraphCharacterReference(result.character, at);
      return;
    }
    const asset =
      result.asset &&
      (s.project.assets.find((a) => a.id === result.asset!.id) ?? result.asset);
    const entity = {
      id: uid(),
      name: result.character.name,
      description: "",
      color: "#8dbbae",
      character: result.character,
    };
    const node = asset
      ? nodeFromAsset(asset, at?.x ?? 0, at?.y ?? 0)
      : makeNode({
          kind: "region",
          name: result.character.name,
          width: 280,
          height: 400,
          color: "#8dbbae",
        });
    Object.assign(node, {
      ...characterPrompt(result.character),
      layoutLabel: "character",
      entityId: entity.id,
    });
    const nodes = arrangeSceneNodes(
      s.project,
      [node],
      visibleSceneBox(s.project),
      at,
    );
    if (
      !s.command({
        kind: "add",
        assets:
          asset && !s.project.assets.some((a) => a.id === asset.id)
            ? [asset]
            : [],
        nodes,
        entities: [entity],
      })
    )
      return;
    s.select([node.id]);
    window.dispatchEvent(new CustomEvent("prompt:results"));
    if (result.warning) s.notify(result.warning);
  } catch (e) {
    useStore.getState().notify(e instanceof Error ? e.message : String(e));
  }
}
export function placePromptText(
  text: string,
  label = "提示词卡片",
  at?: Point,
) {
  const s = useStore.getState();
  if (isWorkflowView(s.project)) {
    addGraphTextReference(text, label, at);
    return;
  }
  const node = makeNode({
    kind: "prompt",
    name: label,
    text,
    width: 280,
    height: 160,
  });
  const nodes = arrangeSceneNodes(
    s.project,
    [node],
    visibleSceneBox(s.project),
    at,
  );
  s.command({ kind: "add", assets: [], nodes });
}
export async function save(saveAs = false) {
  const s = useStore.getState();
  if (s.loadFailed) {
    s.notify("请先打开项目或新建工作区，再保存。");
    return;
  }
  useStore.setState({ saveState: "saving" });
  try {
    const file = await window.desktop.saveProject(s.project, saveAs);
    useStore.setState({
      file: file ?? s.file,
      saveState:
        useStore.getState().project === s.project ? "saved" : "pending",
    });
    if (file) s.notify("项目已保存");
  } catch (e) {
    useStore.setState({ saveState: "error" });
    s.notify("保存失败，内存草稿仍保留：" + String(e));
  }
}
export async function flush() {
  const s = useStore.getState();
  if (s.loadFailed || !s.ready) return;
  try {
    await window.desktop.recover(s.project);
    if (useStore.getState().project === s.project)
      useStore.setState({ saveState: "saved" });
  } catch (e) {
    useStore.setState({ saveState: "error" });
    s.notify("自动保存失败：" + String(e));
    throw e;
  }
}
export async function open() {
  if (useStore.getState().busy) return;
  useStore.setState({ busy: true });
  try {
    await flush();
    const r = await window.desktop.openProject();
    if (r?.project) {
      useStore.getState().load(r.project, r.file);
      if (r.missing.length || r.changed.length)
        useStore
          .getState()
          .notify(
            `离线素材：${r.missing.join("、")}\n源文件已变化：${r.changed.join("、")}\n保留原裁切关系，请恢复原文件；重新导入将创建独立来源。`,
          );
    }
  } catch (e) {
    useStore.getState().notify(String(e));
  } finally {
    useStore.setState({ busy: false });
  }
}
export async function newProject() {
  if (useStore.getState().busy) return;
  useStore.setState({ busy: true });
  try {
    await flush();
    await window.desktop.newProject();
    useStore.getState().load(newProjectWithSkill(), null);
    await flush();
    navigate("fit");
  } catch (e) {
    useStore.getState().notify("新建失败：" + String(e));
  } finally {
    useStore.setState({ busy: false });
  }
}
function clipboardScene(): ClipboardScene {
  const s = useStore.getState(),
    ids = roots(s.project, [
      ...s.selection,
      ...s.project.regions
        .filter((r) => s.selection.includes(r.id))
        .map((r) => r.ownerNodeId),
    ]),
    all = descendants(s.project, ids);
  const explicitNodes = descendants(
    s.project,
    s.selection.filter((id) => s.project.nodes.some((n) => n.id === id)),
  );
  const wantedRegions = new Set(
    regionIds(s.project, [
      ...explicitNodes,
      ...s.selection.filter((id) => s.project.regions.some((r) => r.id === id)),
    ]),
  );
  const regions = s.project.regions
    .filter((r) => wantedRegions.has(r.id))
    .map((r) => ({
      ...r,
      parentRegionId:
        r.parentRegionId && wantedRegions.has(r.parentRegionId)
          ? r.parentRegionId
          : null,
    }));
  const nodes = s.project.nodes
    .filter((n) => all.includes(n.id))
    .map((n) =>
      ids.includes(n.id)
        ? { ...n, ...decompose(worldMatrix(s.project, n)), parentId: null }
        : structuredClone(n),
    );
  return {
    format: "tk-canvas/1",
    nodes,
    assets: s.project.assets.filter((a) =>
      nodes.some((n) => n.sourceAssetId === a.id),
    ),
    entities: s.project.entities.filter(
      (e) =>
        nodes.some((n) => n.entityId === e.id) ||
        regions.some((r) => r.entityId === e.id),
    ),
    regions,
  };
}
export async function copy(cut = false) {
  const s = useStore.getState();
  if (!s.selection.length) return;
  try {
    const scene = clipboardScene(),
      png = canvasApi.copySelection?.();
    const operation = clipboardOperation.then(() =>
      window.desktop.writeClipboard(scene, png),
    );
    clipboardOperation = operation.catch(() => {});
    await operation;
    pasteCount = 0;
    if (cut) s.command({ kind: "delete", ids: s.selection });
    else
      s.notify(
        s.selection.some((id) => s.project.regions.some((r) => r.id === id))
          ? "已复制区域与所属图片，保留原图坐标"
          : "已复制场景对象和预览图像",
      );
  } catch (e) {
    s.notify(String(e));
  }
}
export async function paste(inPlace = false, at?: Point) {
  try {
    await clipboardOperation;
    const s = useStore.getState(),
      clip = await window.desktop.readClipboard();
    if ("imported" in clip) {
      addImported(clip.imported, at);
      return;
    }
    if ("text" in clip) {
      if (clip.text.trim()) placePromptText(clip.text, undefined, at);
      else s.notify("剪贴板中没有可用对象、图片或文字");
      return;
    }
    if (at && s.project.workspace.editorView === "workflow") {
      addImported({ assets: clip.scene.assets, errors: [] }, at);
      return;
    }
    const map = new Map(clip.scene.nodes.map((n) => [n.id, uid()])),
      offset = inPlace ? 0 : 24 * ++pasteCount;
    // Preserve semantic identity and original crop, but each copied view is a new
    // instance and does not participate in reassembling the original split batch.
    const nodes = clip.scene.nodes.map((n) => ({
      ...n,
      id: map.get(n.id)!,
      parentId: n.parentId ? (map.get(n.parentId) ?? null) : null,
      x: n.x + (n.parentId ? 0 : offset),
      y: n.y + (n.parentId ? 0 : offset),
      fragmentId: n.fragmentId ? uid() : null,
      splitId: null,
      locked: false,
    }));
    const regionMap = new Map(
      (clip.scene.regions ?? []).map((r) => [r.id, uid()]),
    );
    // The add command carries entity definitions too, so paste remains one undo step.
    s.command({
      kind: "add",
      assets: clip.scene.assets,
      nodes,
      entities: clip.scene.entities,
      regions: (clip.scene.regions ?? []).map((r) => ({
        ...r,
        id: regionMap.get(r.id)!,
        originId: null,
        ownerNodeId: map.get(r.ownerNodeId)!,
        parentRegionId: r.parentRegionId
          ? (regionMap.get(r.parentRegionId) ?? null)
          : null,
        locked: false,
      })),
    });
  } catch (e) {
    useStore.getState().notify(String(e));
  }
}
export async function exportOutput() {
  const s = useStore.getState();
  try {
    if (!canvasApi.exportOutput) throw Error("画布尚未就绪");
    useStore.setState({ busy: true });
    const png = await canvasApi.exportOutput();
    const file = await window.desktop.exportImage(png);
    if (file) s.notify("已导出 PNG：" + file);
  } catch (e) {
    s.notify(String(e));
  } finally {
    useStore.setState({ busy: false });
  }
}
