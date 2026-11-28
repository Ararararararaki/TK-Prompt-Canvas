import { test, expect } from "vitest";
import {
  AI_PRESETS,
  composeAiSkill,
  normalizeAiDescription,
} from "../shared/ai-presets";

const layout = composeAiSkill({ preset: "moss-regions", auxiliarySkills: [] });
const captionSkill = composeAiSkill({
  preset: "faithful",
  auxiliarySkills: [],
});

test("moss-regions composes a layout skill whose own contract demands an English object caption", () => {
  expect(layout.presetId).toBe("moss-regions");
  expect(layout.output).toBe("layout");
  expect(layout.version).toBe("canvas-skills/4");
  // 契约文本是本仓库补充的，必须逐字进入冻结快照（不能只写进预设元数据里）
  expect(layout.instructions).toContain("中文只允许出现在 uncertainty 里");
  expect(layout.instructions).toContain("不写 bbox");
  // 输出语言默认英文来自 base 段落，所有 skill 共享
  expect(layout.instructions).toContain("输出语言默认英文");
  // 官方 skill 原文参与拼装，而不是我们用 rule 冒充原文
  expect(layout.instructions).toContain(
    "【OpenMOSS 官方 Skill 原文 · moss-image-prompt-enhancer",
  );
  expect(AI_PRESETS.find((p) => p.id === "moss-regions")?.output).toBe(
    "layout",
  );
});

test("合法的英文对象描述原样通过，且不带任何修正记录", () => {
  const caption =
    "A weathered wooden chair with a green cushion, resting against a pale linen wall.";
  expect(normalizeAiDescription(caption, layout)).toEqual({
    text: caption,
    issues: [],
  });
  expect(normalizeAiDescription(`  ${caption}  `, layout)?.text).toBe(caption);
});

test("中文不再拒收：文字保留下来，只记录「需拆到 text 字段」", () => {
  const chinese = "一位绿发少女侧躺在床单上";
  const value = normalizeAiDescription(chinese, layout);
  expect(value?.text).toBe(chinese);
  expect(value?.issues.join()).toMatch(/中文/);
});

test("标签串不再拒收：保留正文并提示补完整句子", () => {
  const value = normalizeAiDescription("1girl, blue eyes, long hair", layout);
  expect(value?.text).toBe("1girl, blue eyes, long hair");
  expect(value?.issues.join()).toMatch(/标签串/);
});

test("超长 caption 截断到 2400 字而不是拒收整份", () => {
  const long =
    "A weathered wooden chair remains against the pale linen wall ".repeat(41);
  expect(long.length).toBeGreaterThan(2400);
  const value = normalizeAiDescription(long, layout);
  expect(value).not.toBeNull();
  expect(value!.text.length).toBeLessThanOrEqual(2400);
  expect(value!.issues.join()).toMatch(/过长/);
});

test("句子过多只记一条记录，文字仍保留", () => {
  const many =
    "A chair sits alone. A table stands beside it. A lamp hangs above. A rug lies under both. A window glows behind. A door stands shut. A clock hangs quietly. A shelf waits empty. A rug edge curls. A lamp cord sags. A chair leg scuffs. A table drawer gapes. A wall mark fades. A corner darkens.";
  expect(many.length).toBeLessThan(2400);
  const value = normalizeAiDescription(many, layout);
  expect(value?.issues.join()).toMatch(/句子偏多/);
  expect(value?.text).toBe(many);
});

test("英文要求只属于 layout 输出，普通 caption 里的中文原样保留", () => {
  const chinese = "一位绿发少女侧躺在床单上，穿着白色连衣裙。";
  expect(normalizeAiDescription(chinese, captionSkill)).toEqual({
    text: chinese,
    issues: [],
  });
  expect(normalizeAiDescription(chinese, layout)?.issues.length).toBe(1);
});

test("结构化的残留会被剥掉而不是丢弃整份输出", () => {
  const json = normalizeAiDescription('{"items":[{"nodeId":"n1"}]}', layout);
  expect(json).not.toBeNull();
  expect(json!.issues.join()).toMatch(/JSON/);
  expect(json!.text.startsWith("{")).toBe(false);

  const boxed = normalizeAiDescription(
    "a chair at bbox: [100,80,200,180]",
    layout,
  );
  expect(boxed!.issues.join()).toMatch(/坐标/);
  expect(boxed!.text).not.toMatch(/bbox/);
});

test("真的没有文字时才返回 null（这时才轮得到报错）", () => {
  expect(normalizeAiDescription("   ", layout)).toBeNull();
  expect(normalizeAiDescription("```json", layout)).toBeNull();
});
