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
/** Format complete rows locally. Never discard an answer over wording, tags or position. */
export function boundCaption(raw: string, people: PersonBinding[] = []) {
  const text = raw.trim();
  try {
    const data = JSON.parse(text.replace(/^\x60\x60\x60(?:json)?\s*|\s*\x60\x60\x60$/gi, ""));
    if (!Array.isArray(data?.people) || !data.people.length ||
        data.people.some((r: any) => typeof r?.description !== "string" || !r.description.trim()) ||
        (data.scene != null && typeof data.scene !== "string")) return text;
    const parts = [...data.people].sort((a,b)=>a.identityIndex-b.identityIndex).map((r) => {
      const person = people.find((p) => p.index === Number(r.identityIndex));
      const side = (person && directionOf(person)) || r.side;
      const prefix = side === "left" || side === "right" ? "On the " + side + " of the frame, "
        : side === "center" ? "In the center of the frame, " : "";
      const body = r.description.trim();
      return prefix + body + (/[.!?。！？]$/.test(body) ? "" : ".");
    });
    return [...parts, data.scene?.trim()].filter(Boolean).join(" ");
  } catch {
    return text;
  }
}
