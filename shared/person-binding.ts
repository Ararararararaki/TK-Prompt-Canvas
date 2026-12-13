import { z } from "zod";
import { isPyFloat } from "./moss/vendor/json";
import { standaloneCaption } from "./prompt-output";

export type PersonBinding = {
  index: number;
  name: string;
  tag?: string;
  target?: string;
  point?: [number, number];
};
const directions: Record<string, string> = {
  左侧: "left",
  左边: "left",
  居中: "center",
  中间: "center",
  右侧: "right",
  右边: "right",
  left: "left",
  right: "right",
  center: "center",
};
export function directionOf(p: PersonBinding) {
  const text = p.target?.trim().toLowerCase() ?? "";
  if (Object.hasOwn(directions, text)) return directions[text];
  const sides = new Set<string>();
  if (
    /左侧|左边|最左|左方|画面左|左上|左下|\bleftmost\b|\bon (?:the )?left\b/i.test(
      text,
    )
  )
    sides.add("left");
  if (/居中|中间|正中|中央|\b(?:centre|center|middle)\b/i.test(text))
    sides.add("center");
  if (
    /右侧|右边|最右|右方|画面右|右上|右下|\brightmost\b|\bon (?:the )?right\b/i.test(
      text,
    )
  )
    sides.add("right");
  return sides.size === 1 ? [...sides][0] : "";
}
// Only bind a literal tag that the user has explicitly provided. Never infer a name from an image or card title.
export function suppliedTag(text?: string) {
  const tags = text?.match(/(?:^|[\s,])[\w'.-]+_\([\w'.!-]+\)(?=$|[\s,.])/g);
  return tags?.length === 1 ? tags[0].replace(/^[,\s]+/, "") : undefined;
}
function fail(p: PersonBinding, why: string): never {
  throw Error(
    "角色对应错误：" +
      p.index +
      " " +
      p.name +
      "（" +
      (p.target || "自动定位") +
      "）" +
      why,
  );
}
const mentions = (text: string, tag: string) =>
  (" " + text.toLowerCase().replace(/[\s,.:;!?"'“”]+/gu, " ") + " ").includes(
    " " + tag.toLowerCase().replace(/[\s,.:;!?"'“”]+/gu, " ") + " ",
  );
function verify(p: PersonBinding, people: PersonBinding[], text: string) {
  if (p.tag && !mentions(text, p.tag)) fail(p, "缺少该角色的标准标签");
  if (
    people.some(
      (other) => other.tag && other.tag !== p.tag && mentions(text, other.tag),
    )
  )
    fail(p, "混入了其他角色");
  const expected = directionOf(p);
  if (expected) {
    const sides = Array.from(
      text.matchAll(
        /\b(?:on|at|in|occupying|positioned at)\s+(?:the\s+)?(?:viewer['’]s\s+|frame['’]s\s+)?(left|right|center|centre)\b(?!\s+(?:hand|arm|eye|leg|shoulder|of))/gi,
      ),
      (m) => m[1].toLowerCase().replace("centre", "center"),
    );
    for (const m of text.matchAll(
      /\b(left|right)(?:most|[- ]side)\s+(?:man|woman|person|figure|subject|character)\b/gi,
    ))
      sides.push(m[1].toLowerCase());
    if (sides.some((s) => s !== expected)) fail(p, "正文方位矛盾");
  }
}
const row = z.object({
  identityIndex: z.number().int(),
  side: z.enum(["left", "center", "right", "other"]),
  description: z.string().trim().min(1),
});
const reply = z.object({ people: z.array(row), scene: z.string() });
export function boundCaption(raw: string, people: PersonBinding[]) {
  let data;
  try {
    data = reply.parse(
      JSON.parse(
        raw.trim().replace(/^\x60\x60\x60(?:json)?\s*|\s*\x60\x60\x60$/gi, ""),
      ),
    );
  } catch {
    throw Error("角色对应错误：未按角色返回分开的描述");
  }
  const parts = people.map((p) => {
    const rows = data.people.filter((r) => r.identityIndex === p.index);
    if (rows.length !== 1) fail(p, "缺少或重复人物");
    const r = rows[0],
      expected = directionOf(p);
    if (expected && r.side !== expected) fail(p, "位置写成了 " + r.side);
    verify(p, people, r.description);
    const prefix =
      r.side === "other"
        ? ""
        : r.side === "center"
          ? "In the center of the frame, "
          : "On the " + r.side + " of the frame, ";
    return prefix + r.description.replace(/[.!。]*$/, "") + ".";
  });
  if (data.people.length !== people.length)
    throw Error("角色对应错误：多出了分配对象");
  return standaloneCaption([...parts, data.scene.trim()].join(" ").trim());
}
export function verifyLayoutBindings(
  draft: {
    width: number;
    height: number;
    items: { label: string; caption: string; bbox: number[] }[];
  },
  people: PersonBinding[],
) {
  const persons = draft.items.filter((i) => i.label === "character");
  for (const p of people) {
    const item = persons[p.index - 1];
    if (!item) fail(p, "缺少人物框");
    verify(p, people, item.caption);
    const [x, y, r, b] = item.bbox.map((v) =>
      isPyFloat(v) ? v.value : Number(v),
    );
    if (![x, y, r, b].every(Number.isFinite)) fail(p, "人物框坐标无效");
    const mid = (x + r) / (2 * draft.width),
      side = directionOf(p);
    if (
      (side === "left" && mid >= 0.5) ||
      (side === "right" && mid <= 0.5) ||
      (side === "center" && Math.abs(mid - 0.5) > 0.19)
    )
      fail(p, "人物框与指定位置不符");
    if (p.point) {
      const [px, py] = [p.point[0] * draft.width, p.point[1] * draft.height];
      if (px < x || px > r || py < y || py > b) fail(p, "人物框未覆盖选定位置");
    }
  }
}
