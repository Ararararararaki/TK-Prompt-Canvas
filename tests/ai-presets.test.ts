import { test, expect } from "vitest";
import { aiConfigSchema } from "../shared/ai";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { SKILL_SOURCES } from "../shared/ai-skill-sources.generated";
import {
  AI_PRESETS,
  composeAiSkill,
  normalizeAiDescription,
  validateAiDescription,
} from "../shared/ai-presets";

test("Old settings receive an application preset with identifiable sources and bounded auxiliaries", () => {
  const old = aiConfigSchema.parse({ wdModel: "model.onnx" });
  expect(old.preset).toBe("faithful");
  expect(composeAiSkill(old).instructions).toContain("不是定位结果");
  for (const preset of AI_PRESETS) {
    const skill = composeAiSkill({
      preset: preset.id,
      auxiliarySkills: preset.skills,
    });
    expect(skill.version).toBe("canvas-skills/4");
    expect(skill.output).toBe(preset.output);
    expect(skill.instructions).toContain("应用预设决定");
    expect(skill.instructions).toContain("应用响应契约");
    expect(skill.sources.length).toBeGreaterThan(0);
    expect(skill.sources[0].sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(skill.instructions).toContain("每个请求 nodeId 恰好一条");
  }
  expect(() =>
    composeAiSkill({
      preset: "faithful",
      auxiliarySkills: ["moss-regions"] as any,
    }),
  ).toThrow();
  expect(() =>
    aiConfigSchema.parse({
      auxiliarySkills: [
        "count-occlusion",
        "fragment-scope",
        "character-detail",
        "object-material",
        "light-space",
      ],
    }),
  ).toThrow();
});

test("Tag skill normalizes case/underscores/deduplication and keeps salvageable junk", () => {
  const skill = composeAiSkill({ preset: "wd14-review", auxiliarySkills: [] });
  expect(
    normalizeAiDescription("1Girl, long_hair, long hair, BLUE_EYES", skill)
      ?.text,
  ).toBe("1girl, long hair, blue eyes");
  // 中文、整句、结构化残留、空标签：尽量救——能留的标签留下，问题记成 issue。
  expect(normalizeAiDescription("这是角色名, blue eyes", skill)?.text).toBe(
    "blue eyes",
  );
  expect(
    normalizeAiDescription("a woman is wearing a blue coat", skill)?.text,
  ).toBe("a woman is wearing a blue coat");
  expect(normalizeAiDescription('{"caption":"a chair"}', skill)).toBeNull();
  expect(normalizeAiDescription("tag,,another_tag", skill)?.text).toBe(
    "tag, another tag",
  );
});

test("Local tag rules are quoted with provenance but never called official", () => {
  const skill = composeAiSkill({ preset: "wd14-review", auxiliarySkills: [] });
  expect(skill.instructions).toContain("分隔符必须是");
  expect(skill.instructions).toContain("下划线必须换成空格");
  expect(skill.sources[0].origin).toContain("anima-tagger");
  expect(skill.sources[0].official).toBe(false);
  expect(skill.instructions).not.toContain("OpenMOSS 官方");
});

test("MOSS sends both complete upstream files byte-for-byte, pinned by revision and SHA-256", () => {
  const skill = composeAiSkill({
    preset: "faithful",
    auxiliarySkills: [],
    pipeline: "wd14-layout",
  });
  const manifest = JSON.parse(
    readFileSync("skills/moss-image-prompt-enhancer/upstream.json", "utf8"),
  );
  for (const id of [
    "moss-image-prompt-enhancer",
    "moss-layout-reference",
  ] as const) {
    const source = SKILL_SOURCES[id];
    const raw = readFileSync(source.origin);
    expect(source.official).toBe(true);
    expect(source.revision).toBe(manifest.revision);
    expect(createHash("sha256").update(raw).digest("hex")).toBe(source.sha256);
    expect(source.text).toBe(raw.toString("utf8"));
    expect(skill.instructions).toContain(source.text);
    expect(skill.sources.find((s) => s.id === id)?.sha256).toBe(source.sha256);
  }
  expect(skill.instructions).toContain("There are no nested/local coordinate");
  expect(skill.instructions).toContain("same width and height");
  expect(skill.instructions).toContain("应用响应契约");
});

test("Caption and MOSS skills refuse tag strings and coordinates; validation does not pretend to verify visual truth", () => {
  const skill = composeAiSkill({
    preset: "moss-regions",
    auxiliarySkills: ["fragment-scope"],
  });
  expect(
    validateAiDescription("A wooden chair with a green cushion.", skill),
  ).toBe("A wooden chair with a green cushion.");
  // 标签串、坐标标记、残留框标记都不再整份丢弃：正文留下、问题记成 issue。
  expect(
    normalizeAiDescription("1girl, blue_eyes, long_hair", skill)?.text,
  ).toContain("1girl");
  expect(
    normalizeAiDescription("a chair at bbox: [0,0,1,1]", skill)?.issues.join(),
  ).toMatch(/坐标/);
  expect(normalizeAiDescription("<|box_start|>a chair", skill)?.text).toContain(
    "a chair",
  );
  expect(normalizeAiDescription("", skill)).toBeNull();
  expect(skill.instructions).toContain("sourceCrop");
  // caption 规则必须来自 MOSS skill 原文，而不是我们自己写的
  expect(skill.instructions).toContain("cohesive prose");
  expect(skill.sources.map((v) => v.id)).toContain(
    "moss-image-prompt-enhancer",
  );
  // Layout 模式：中文 caption 不再被拒，而是标成「需拆到 text」后保留；英文原样通过。
  expect(
    normalizeAiDescription("一位绿发少女侧躺在床单上", skill)?.issues.join(),
  ).toMatch(/中文/);
  expect(
    normalizeAiDescription("A green-haired girl lying on a bedsheet", skill)
      ?.issues,
  ).toEqual([]);
  expect(skill.output).toBe("layout");
  expect(skill.instructions).toContain("英文");
});
