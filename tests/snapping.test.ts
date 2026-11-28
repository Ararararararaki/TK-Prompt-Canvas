import { describe, it, expect } from "vitest";
import { snapTranslation, visibleGridStep } from "../src/core/snapping";
import { emptyProject, projectSchema } from "../shared/model";
const box = { x: 30, y: 60, width: 100, height: 50 };
describe("世界网格和磁性吸附", () => {
  it("多选整体的包围盒吸附，两轴保持同一平移量", () => {
    const r = snapTranslation(
      box,
      { x: 3, y: 2 },
      { zoom: 1, grid: true, gridSize: 32, objects: [] },
    );
    expect(r.delta).toEqual({ x: 2, y: 4 });
    expect(r.x).toEqual({ at: 32, kind: "grid" });
  });
  it("负坐标吸附且不受相机平移影响", () => {
    const r = snapTranslation(
      { ...box, x: -70, y: -40 },
      { x: 5, y: 7 },
      { zoom: 1, grid: true, gridSize: 32, objects: [] },
    );
    expect(r.delta).toEqual({ x: 6, y: 8 });
  });
  it("阈值为屏幕像素，远离格线时自由移动", () => {
    expect(
      snapTranslation(
        box,
        { x: 15, y: 15 },
        { zoom: 2, grid: true, gridSize: 32, objects: [] },
      ).x,
    ).toBeUndefined();
    expect(
      snapTranslation(
        box,
        { x: 15, y: 15 },
        { zoom: 0.25, grid: true, gridSize: 32, objects: [] },
      ).x?.at,
    ).toBe(32);
  });
  it("对象和网格比较最近候选，重合时不抖动", () => {
    const r = snapTranslation(
      box,
      { x: 4, y: 4 },
      {
        zoom: 1,
        grid: true,
        gridSize: 32,
        objects: [{ x: 35, y: 64, width: 100, height: 50 }],
      },
    );
    expect(r.x).toEqual({ at: 35, kind: "object" });
    expect(r.y).toEqual({ at: 64, kind: "grid" });
  });
  it("禁用两种模式不改变自由坐标；视觉抽稀不改设定间距", () => {
    expect(
      snapTranslation(
        box,
        { x: 3.5, y: -7.2 },
        { zoom: 1, grid: false, gridSize: 32, objects: [] },
      ).delta,
    ).toEqual({ x: 3.5, y: -7.2 });
    expect(visibleGridStep(32, 0.02)).toBe(1024);
  });
  it("旧项目补全网格默认值而不改变对象", () => {
    const p = emptyProject(),
      legacy = JSON.parse(JSON.stringify(p));
    delete legacy.workspace.gridVisible;
    delete legacy.workspace.gridSnap;
    delete legacy.workspace.gridSize;
    const r = projectSchema.parse(legacy);
    expect(r.workspace.gridSize).toBe(32);
    expect(r.nodes).toEqual(p.nodes);
    expect(r.workspace.gridSnap).toBe(false);
  });
});
