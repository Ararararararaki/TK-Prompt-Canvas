import { describe, expect, it } from "vitest";
import { emptyProject, makeNode, type Project } from "../shared/model";
import { compileScene } from "../shared/moss/adapter";

/** Layout 只接受 16 倍数画布；896 = 16 × 56，928 = 16 × 58。 */
function stage(patch: Partial<Project> = {}): Project {
  const project = emptyProject();
  project.canvas = { ...project.canvas, width: 1024, height: 896 };
  project.prompt = "桌上一只杯子，右侧一块招牌";
  return Object.assign(project, patch);
}

const allIntegers = (bbox: number[]) => bbox.every(Number.isInteger);

const errors = (issues: { level: string }[]) =>
  issues.filter((issue) => issue.level === "error");

describe("MOSS Layout bbox 是节点在画布上的真实区域", () => {
  it("位置与缩放换算成世界坐标，不是原图像素区域", () => {
    const project = stage();
    project.nodes = [
      makeNode({
        id: "cup",
        kind: "region",
        x: 100,
        y: 80,
        width: 200,
        height: 100,
        scaleX: 2,
        scaleY: 2,
        description: "象牙白陶瓷杯",
      }),
    ];
    const result = compileScene(project);
    expect(result.issues).toEqual([]);
    // 世界宽高 = 局部 200 × 100 乘 scale 2，再叠加节点位置。
    expect(result.draft.items[0].bbox).toEqual([100, 80, 500, 280]);
    expect(allIntegers(result.draft.items[0].bbox)).toBe(true);
    expect(result.draft.items[0].bbox[2] - result.draft.items[0].bbox[0]).toBe(
      400,
    );
  });

  it("组内子节点用世界坐标，父级平移与缩放同样生效", () => {
    const project = stage();
    project.nodes = [
      makeNode({
        id: "grp",
        kind: "group",
        x: 50,
        y: 40,
        width: 1,
        height: 1,
      }),
      makeNode({
        id: "child",
        kind: "region",
        parentId: "grp",
        x: 10,
        y: 10,
        width: 100,
        height: 50,
        description: "青花小碗",
      }),
    ];
    const translated = compileScene(project);
    // 局部 (10,10)-(110,60) + 组位移 (50,40)。
    expect(translated.draft.items[0].bbox).toEqual([60, 50, 160, 100]);
    expect(translated.mapping[0].nodeIds).toEqual(["child"]);

    project.nodes[0].scaleX = 2;
    const scaled = compileScene(project);
    // 组横向放大 2 倍：x 从 50+2×10 到 50+2×110，y 不变。
    expect(scaled.draft.items[0].bbox).toEqual([70, 50, 270, 100]);
  });

  it("旋转 90° 退化为轴对齐外包框，并给出 rotation 警告", () => {
    const project = stage();
    project.nodes = [
      makeNode({
        id: "sign",
        kind: "region",
        x: 100,
        y: 80,
        width: 200,
        height: 100,
        rotation: 90,
        description: "竖排招牌",
      }),
    ];
    const result = compileScene(project);
    // 绕自身原点旋转后长宽互换：(100,80)-(300,180) → (0,80)-(100,280)。
    expect(result.draft.items[0].bbox).toEqual([0, 80, 100, 280]);
    expect(allIntegers(result.draft.items[0].bbox)).toBe(true);
    const rotation = result.issues.filter((issue) =>
      issue.message.includes("旋转"),
    );
    expect(rotation).toHaveLength(1);
    expect(rotation[0].level).toBe("warning");
    expect(rotation[0].nodeIds).toEqual(["sign"]);
  });

  it("非整数世界坐标按边取整，bbox 始终是整数", () => {
    const project = stage();
    project.nodes = [
      makeNode({
        id: "blur",
        kind: "region",
        x: 100.4,
        y: 80.6,
        width: 200,
        height: 100,
        scaleX: 1.5,
        scaleY: 1.5,
        description: "半透明水杯",
      }),
    ];
    const result = compileScene(project);
    // 世界框 100.4,80.6 - 400.4,230.6；四条边各自四舍五入。
    expect(result.draft.items[0].bbox).toEqual([100, 81, 400, 231]);
    expect(allIntegers(result.draft.items[0].bbox)).toBe(true);
  });

  it("旋转浮点噪声（-1.2e-14）不会被误报为超出画布", () => {
    const project = stage();
    // 180° 旋转让左上角带 -1e-14 量级的负噪声，几何上仍在画布内。
    project.nodes = [
      makeNode({
        id: "flipped",
        kind: "region",
        x: 100,
        y: 800,
        width: 100,
        height: 100,
        rotation: 180,
        description: "翻转的海报",
      }),
    ];
    const result = compileScene(project);
    expect(errors(result.issues)).toEqual([]);
    expect(result.draft.items[0].bbox).toEqual([0, 700, 100, 800]);
    expect(allIntegers(result.draft.items[0].bbox)).toBe(true);
  });

  it("负坐标不裁剪时报 error，开启裁剪后结果仍为整数", () => {
    const project = stage();
    project.nodes = [
      makeNode({
        id: "edge",
        kind: "region",
        x: -10,
        y: -10,
        width: 200,
        height: 100,
        description: "贴边的杯子",
      }),
    ];
    const strict = compileScene(project);
    expect(strict.prompt).toBeNull();
    expect(
      strict.issues.some(
        (issue) => issue.level === "error" && issue.nodeIds.includes("edge"),
      ),
    ).toBe(true);

    const clipped = compileScene(project, { clip: true });
    expect(errors(clipped.issues)).toEqual([]);
    expect(clipped.draft.items[0].bbox).toEqual([0, 0, 190, 90]);
    expect(allIntegers(clipped.draft.items[0].bbox)).toBe(true);
    expect(
      clipped.issues.some(
        (issue) => issue.level === "warning" && issue.message.includes("裁剪"),
      ),
    ).toBe(true);
    expect(clipped.prompt).not.toBeNull();
  });

  it("轻微越界的负坐标取整为 0 而不是 -0", () => {
    const project = stage();
    project.nodes = [
      makeNode({
        id: "near-edge",
        kind: "region",
        x: -0.3,
        y: 80,
        width: 100,
        height: 100,
        description: "略微出框的杯子",
      }),
    ];
    const result = compileScene(project);
    expect(errors(result.issues)).toEqual([]);
    expect(Object.is(result.draft.items[0].bbox[0], 0)).toBe(true);
    expect(result.draft.items[0].bbox).toEqual([0, 80, 100, 180]);
  });

  it("reference / 隐藏 / 不参与输出 / 透明度为 0 的节点被排除", () => {
    const project = stage();
    project.nodes = [
      makeNode({
        id: "kept",
        kind: "region",
        x: 100,
        y: 80,
        width: 100,
        height: 100,
        description: "主杯子",
      }),
      makeNode({
        id: "reference",
        kind: "region",
        x: 300,
        y: 80,
        width: 100,
        height: 100,
        layoutLabel: "reference",
        description: "参考图",
      }),
      makeNode({
        id: "hidden",
        kind: "region",
        x: 500,
        y: 80,
        width: 100,
        height: 100,
        visible: false,
        description: "隐藏杯子",
      }),
      makeNode({
        id: "excluded",
        kind: "region",
        x: 700,
        y: 80,
        width: 100,
        height: 100,
        participates: false,
        description: "不参与输出的杯子",
      }),
      makeNode({
        id: "invisible",
        kind: "region",
        x: 900,
        y: 80,
        width: 100,
        height: 100,
        opacity: 0,
        description: "全透明杯子",
      }),
    ];
    const result = compileScene(project);
    expect(result.draft.items).toHaveLength(1);
    expect(result.mapping[0].nodeIds).toEqual(["kept"]);
    expect(errors(result.issues)).toEqual([]);
  });

  it("隐藏的分组会连带排除其子节点", () => {
    const project = stage();
    project.nodes = [
      makeNode({
        id: "grp",
        kind: "group",
        x: 50,
        y: 40,
        width: 1,
        height: 1,
        visible: false,
      }),
      makeNode({
        id: "child",
        kind: "region",
        parentId: "grp",
        x: 10,
        y: 10,
        width: 100,
        height: 50,
        description: "被藏起来的碗",
      }),
      makeNode({
        id: "visible",
        kind: "region",
        x: 200,
        y: 200,
        width: 100,
        height: 100,
        description: "露在外面的盘子",
      }),
    ];
    const result = compileScene(project);
    expect(result.draft.items).toHaveLength(1);
    expect(result.mapping[0].nodeIds).toEqual(["visible"]);
  });

  it("画布宽高不是 16 的倍数时报 error issue 且不产出提示词", () => {
    const project = stage({
      canvas: { width: 1000, height: 900, background: "#eeece8" },
    });
    project.nodes = [
      makeNode({
        id: "cup",
        kind: "region",
        x: 100,
        y: 80,
        width: 100,
        height: 100,
        description: "象牙白陶瓷杯",
      }),
    ];
    const result = compileScene(project);
    const dimension = result.issues.filter(
      (issue) => issue.level === "error" && issue.message.includes("16 的倍数"),
    );
    expect(dimension).toHaveLength(1);
    expect(dimension[0].nodeIds).toEqual([]);
    expect(result.prompt).toBeNull();
  });
});
