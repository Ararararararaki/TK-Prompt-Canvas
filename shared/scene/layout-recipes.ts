import { makeNode, type Project } from "../model";
import type { Command } from "./commands";
export const recipeIds = [
  "single-portrait",
  "dual-composition",
  "text-poster",
  "comic-panels",
] as const;
export const LAYOUT_RECIPES = recipeIds.map((id, i) => ({
  id,
  name: ["单人精绘", "双人构图", "文字海报", "漫画分格"][i],
}));
export function commandsFromLayoutRecipe(
  p: Project,
  id: (typeof recipeIds)[number],
): Command[] {
  const [width, height] = [
    [832, 1216],
    [1216, 832],
    [896, 1280],
    [1024, 1536],
  ][recipeIds.indexOf(id)];
  const area = (
    name: string,
    x: number,
    y: number,
    width: number,
    height: number,
    layoutLabel: "character" | "object" | "text" = "character",
  ) =>
    makeNode({
      kind: "region",
      name,
      x,
      y,
      width,
      height,
      layoutLabel,
      description: name,
      text: layoutLabel === "text" ? name : "",
      panel: id === "comic-panels",
    });
  const nodes =
    id === "single-portrait"
      ? [area("主体人物", 96, 64, 640, 1088)]
      : id === "dual-composition"
        ? [
            area("左侧人物", 48, 48, 528, 736),
            area("右侧人物", 640, 48, 528, 736),
          ]
        : id === "text-poster"
          ? [
              area("主视觉", 48, 224, 800, 832, "object"),
              area("主标题", 48, 32, 800, 160, "text"),
              area("副标题", 48, 1088, 800, 128, "text"),
            ]
          : [
              area("上格远景", 32, 32, 960, 720, "object"),
              area("下格特写", 32, 784, 960, 720, "object"),
            ];
  return [
    { kind: "canvas", ...p.canvas, width, height },
    {
      kind: "composition",
      mode: id === "comic-panels" ? "multi_panel" : "single",
    },
    { kind: "add", assets: [], nodes },
  ];
}
