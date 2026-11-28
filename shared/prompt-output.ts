/** The downstream generator receives only this text/Layout, never the reference image. */
export const TEXT_TO_IMAGE_CONTRACT = `OUTPUT USE: Standalone text-to-image generation, NOT image editing or img2img. The generator cannot see any of your reference images. Translate requests such as "keep the original composition" into explicit visible facts: shot size, camera angle, subject placement and scale, body orientation, pose, gaze, hand placement, foreground/background, objects, lighting and spatial relationships. Describe the requested final scene directly. NEVER output editing instructions, "replace X with Y", "keep/preserve the original composition", "same as the reference", "unchanged background", or any other dependency on an unavailable source image. For character replacement, describe the NEW character and retained concrete clothes/pose/scene; omit the old character identity. Geometry is maintained by the program; do not output coordinates.`;

export function standaloneCaption(description: string) {
  const dependency =
    /\b(?:same|identical|unchanged|similar)\s+(?:\w+\s+){0,4}(?:as|to|from)\s+(?:the\s+)?(?:original|reference|source)\b|\b(?:keep|keeping|preserv\w*|retain\w*|maintain\w*|follow\w*)\b[^.!;\n]{0,65}\b(?:original|reference|source image)\b|\b(?:original|reference|source)\s+(?:image'?s?\s+)?(?:composition|pose|framing|background|layout)\b|\b(?:as (?:shown|seen|depicted) in|according to)\s+(?:the\s+)?(?:reference|source|original)\b|\breplace\b[^.!;\n]{0,90}\bwith\b|\bunchanged (?:background|pose|composition)\b/i;
  if (dependency.test(description))
    throw Error("提示词依赖原图，要求改写为可独立生图的具体画面描述");
  return description;
}

const CJK_TEXT = /[\u3400-\u9fff\u3040-\u30ff]/u;
const CJK_RUN =
  /[\u2018\u2019\u201c\u201d\u2013\u2014\u2026\u3000-\u303f\u3040-\u30ff\u3400-\u9fff\ufe30-\ufe4f\uff00-\uffef]+/gu;

export function hasCjk(text: string) {
  return CJK_TEXT.test(text);
}

/**
 * 画布区域描述必须是英文（MOSS Layout 的硬约束），画布上的文字要进 text 字段。
 * 模型常把整句中文写进 description；直接拒收会让人反复重试同一份输出，
 * 所以按句拆开、把中文片段摘出来交给调用方放进 text，英文部分保留。
 */
export function separateCjk(description: string) {
  const parts = description
    .split(/(?<=[.!?\u3002\uff01\uff1f])\s*|\n+/u)
    .map((part) => part.trim())
    .filter(Boolean);
  const english: string[] = [],
    cjk: string[] = [];
  for (const part of parts) {
    if (!CJK_TEXT.test(part)) {
      english.push(part);
      continue;
    }
    for (const run of part.match(CJK_RUN) ?? []) {
      const value = run.trim();
      if (value) cjk.push(value);
    }
    const rest = part
      .replace(CJK_RUN, " ")
      .replace(/\s+/g, " ")
      .replace(/^[\s,.;:!?\u3001\uff0c\u3002\uff1b\uff1a\uff01\uff1f-]+/u, "")
      .replace(/[\s,.;:!?\u3001\uff0c\u3002\uff1b\uff1a\uff01\uff1f-]+$/u, "")
      .trim();
    if (/[A-Za-z]{2}/u.test(rest)) english.push(rest);
  }
  return { description: english.join(" ").trim(), cjk };
}
