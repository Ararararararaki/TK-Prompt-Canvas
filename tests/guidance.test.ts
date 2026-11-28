import { describe, expect, it } from "vitest";
import {
  BUILTIN_GUIDANCE_PRESETS,
  guidanceSource,
  MAX_GUIDANCE_PRESETS,
  applyGuidance,
  deleteGuidancePreset,
  guidanceCatalog,
  isBuiltinGuidance,
  saveGuidancePreset,
} from "../shared/guidance";
import { aiConfigSchema } from "../shared/ai";

const custom = (name: string) =>
  saveGuidancePreset([], { name, mode: "append", instruction: "写清材质。" });

describe("guidance presets", () => {
  it("builtin instructions are quoted from the pinned OpenMOSS skill", () => {
    const byId = new Map(BUILTIN_GUIDANCE_PRESETS.map((p) => [p.id, p]));
    // 内置只保留官方 MOSS 的两条 + 一条清空用的默认，全部来自 skill 原文
    expect([...byId.keys()]).toEqual([
      "builtin-default",
      "builtin-moss-caption",
      "builtin-moss-layout",
    ]);
    const caption = byId.get("builtin-moss-caption")!;
    expect(caption.skill).toBe("moss-image-prompt-enhancer");
    expect(caption.instruction).toContain("cohesive prose");
    expect(caption.instruction).toContain("spatial relations in words");
    const layout = byId.get("builtin-moss-layout")!;
    expect(layout.skill).toBe("moss-image-prompt-enhancer");
    expect(layout.instruction).toContain("bbox");
    const source = guidanceSource(caption)!;
    expect(source.origin).toContain("skills/moss-image-prompt-enhancer");
    expect(source.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(byId.get("builtin-default")!.instruction).toBe("");
  });

  it("lists builtins first and marks them read-only", () => {
    const list = guidanceCatalog(custom("我的预设"));
    expect(list.length).toBe(BUILTIN_GUIDANCE_PRESETS.length + 1);
    expect(list[0].id).toBe("builtin-default");
    expect(list.at(-1)?.name).toBe("我的预设");
    expect(isBuiltinGuidance(list[0].id)).toBe(true);
    expect(isBuiltinGuidance(list.at(-1)!.id)).toBe(false);
  });

  it("applies append and replace without stray blank lines", () => {
    const preset = {
      mode: "append" as const,
      instruction: "只写看得见的细节。",
    };
    expect(applyGuidance("原有要求", preset)).toBe(
      "原有要求\n\n只写看得见的细节。",
    );
    expect(applyGuidance("", preset)).toBe("只写看得见的细节。");
    expect(
      applyGuidance("原有要求", { mode: "replace", instruction: "新要求" }),
    ).toBe("新要求");
    expect(
      applyGuidance("原有要求", { mode: "append", instruction: "  " }),
    ).toBe("原有要求");
  });

  it("refuses to modify or delete builtins", () => {
    expect(() =>
      saveGuidancePreset([], {
        id: "builtin-concise",
        name: "改内置",
        instruction: "x",
      }),
    ).toThrow(/内置预设不能直接修改/);
    expect(() => deleteGuidancePreset([], "builtin-concise")).toThrow(
      /内置预设不能删除/,
    );
  });

  it("validates names and rejects duplicates", () => {
    expect(() =>
      saveGuidancePreset([], { name: "  ", instruction: "x" }),
    ).toThrow(/名称不能为空/);
    expect(() =>
      saveGuidancePreset([], { name: "长".repeat(121), instruction: "x" }),
    ).toThrow(/不能超过 120 字/);
    const one = custom("重复名");
    expect(() =>
      saveGuidancePreset(one, { name: "重复名", instruction: "y" }),
    ).toThrow(/已有同名预设/);
    expect(() =>
      saveGuidancePreset(one, { name: "默认描述", instruction: "y" }),
    ).toThrow(/已有同名预设/);
  });

  it("updates in place and caps the custom list at 100", () => {
    const first = custom("甲");
    const id = first[0].id;
    const renamed = saveGuidancePreset(first, {
      id,
      name: "乙",
      mode: "replace",
      instruction: "替换版",
    });
    expect(renamed).toHaveLength(1);
    expect(renamed[0]).toMatchObject({ name: "乙", mode: "replace" });

    let many = [...Array(MAX_GUIDANCE_PRESETS)].reduce(
      (acc, _, i) =>
        saveGuidancePreset(acc, { name: `预设 ${i}`, instruction: "x" }),
      [] as ReturnType<typeof custom>,
    );
    expect(many).toHaveLength(MAX_GUIDANCE_PRESETS);
    expect(() =>
      saveGuidancePreset(many, { name: "第 101 个", instruction: "x" }),
    ).toThrow(/最多保存 100 个自定义预设/);
    // 已达上限时仍允许更新既有条目
    expect(
      saveGuidancePreset(many, {
        id: many[0].id,
        name: "改名",
        instruction: "y",
      }),
    ).toHaveLength(MAX_GUIDANCE_PRESETS);
  });

  it("keeps deleted presets out of the list", () => {
    const one = custom("待删");
    const left = deleteGuidancePreset(one, one[0].id);
    expect(left).toHaveLength(0);
    expect(guidanceCatalog(left)).toHaveLength(BUILTIN_GUIDANCE_PRESETS.length);
  });

  it("keeps old settings readable and adds an empty preset list", () => {
    const legacy = aiConfigSchema.parse({ instruction: "旧文案" });
    expect(legacy.guidancePresets).toEqual([]);
    const withPresets = aiConfigSchema.parse({
      guidancePresets: [{ id: "g-1", name: "甲", instruction: "乙" }],
    });
    expect(withPresets.guidancePresets[0]).toMatchObject({
      id: "g-1",
      mode: "append",
    });
  });

  it("uses automatic session headers for existing API configurations", () => {
    expect(
      aiConfigSchema.parse({ provider: "opencode-go", transport: "api" }),
    ).toMatchObject({
      transport: "api",
      sessionHeader: "auto",
    });
  });
});
