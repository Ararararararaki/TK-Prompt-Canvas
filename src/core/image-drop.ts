import { addImported, importImages } from "./actions";
import { useWorkbenchMode } from "./workbench-drop";
import { useStore } from "./store";
import { isWorkflowView } from "./workbench-view";
import type { Point } from "../../shared/scene/geometry";

function webUrls(values: string[]) {
  return [
    ...new Set(
      values
        .map((value) => value.trim())
        .filter(
          (value) => /^https?:\/\/\S+$/i.test(value) && value.length <= 8192,
        ),
    ),
  ].slice(0, 8);
}

export function droppedImageUrls(data: DataTransfer) {
  const html = data.getData("text/html");
  if (html && html.length <= 262144) {
    const fragment = document.createElement("template");
    fragment.innerHTML = html;
    const images = webUrls(
      [...fragment.content.querySelectorAll("img")].map(
        (img) => img.getAttribute("src") || img.getAttribute("data-src") || "",
      ),
    );
    if (images.length) return images;
  }
  const links = webUrls(data.getData("text/uri-list").split(/\r?\n/));
  if (links.length) return links;
  const firefox = webUrls([
    data.getData("text/x-moz-url").split(/\r?\n/, 1)[0],
  ]);
  return firefox.length
    ? firefox
    : webUrls(data.getData("text/plain").split(/\r?\n/));
}

export async function importGalleryImage(
  key: string,
  at?: Point,
  workflow?: boolean,
) {
  const state = useStore.getState();
  const sample =
    (workflow ?? isWorkflowView(state.project)) &&
    useWorkbenchMode.getState().workflowMode === "puzzle" &&
    localStorage.getItem("stage.original") !== "1";
  state.notify(sample ? "正在读取画廊预览图" : "正在读取画廊原图");
  try {
    const asset = await window.desktop.galleryImport(key, sample);
    if (useStore.getState().project.id === state.project.id)
      addImported(
        { assets: [asset], errors: [] },
        at,
        workflow ?? isWorkflowView(state.project),
      );
  } catch (error) {
    if (useStore.getState().project.id === state.project.id)
      state.notify(String(error));
  }
}

export async function importDroppedImages(data: DataTransfer, at: Point) {
  // Copy the drag data before any await, while Chromium still exposes it.
  const gallery = data.getData("application/x-tk-gallery");
  if (gallery) return importGalleryImage(gallery, at);
  const files = window.desktop.filePaths([...data.files]);
  const urls = droppedImageUrls(data);
  if (!urls.length) {
    if (files.length) await importImages(files, at);
    else useStore.getState().notify("请拖入图片文件，或从网页拖动图片本身");
    return;
  }
  const { project, notify } = useStore.getState();
  notify("正在导入网页图片");
  try {
    const result = await window.desktop.importWebImages(urls);
    if (useStore.getState().project.id !== project.id) return;
    addImported(result, at, isWorkflowView(project));
    if (result.assets.length && !result.errors.length)
      notify("已导入 " + result.assets.length + " 张网页图片");
  } catch (error) {
    if (useStore.getState().project.id === project.id) notify(String(error));
  }
}
