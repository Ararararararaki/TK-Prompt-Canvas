import { z } from "zod";
import type { CharacterReference, SceneNode } from "./model";
import { tagKey } from "./wd14-result";
import { hasCjk, separateCjk, standaloneCaption } from "./prompt-output";

export const creationCharacterTag = (character: CharacterReference) =>
  tagKey(character.id);

export const isCreationRegion = (
  node: Pick<SceneNode, "kind" | "sourceAssetId">,
) => node.kind === "region" && !node.sourceAssetId;

export const creationReplySchema = z.strictObject({
  description: z.string().trim().min(1).max(18000),
  tags: z.array(z.string().trim().min(1).max(120)).max(100).default([]),
  label: z.enum(["character", "object", "text"]),
  text: z.string().max(4000).optional(),
});

export function creationCharacterQuery(instruction: string) {
  const query =
    instruction
      .match(
        /(?:让|想要|画一个|画出|创作|绘制)\s*([\p{L}\p{N}_()· .-]{1,60}?)(?:在|坐|站|穿|正在|拿着|做|，|,)/u,
      )?.[1]
      ?.trim() ?? "";
  return /^(?:她|他|它|这个角色|该角色|人物|角色|这个人物|此人)$/.test(query)
    ? ""
    : query;
}

export function creationContent(raw: unknown, character?: CharacterReference) {
  const result = creationReplySchema.parse(raw);
  let repaired = false;
  let warning: string | undefined;
  if (hasCjk(result.description)) {
    // 画布文字本来就该放 text，模型却常常顺手写进 description。直接拒收会让人
    // 反复重试同一份输出（0.9.1 用户实际遇到的「莫名被拦截」），所以能救就救。
    const split = separateCjk(result.description);
    if (!/[A-Za-z]{3}/u.test(split.description)) {
      // 整段都没有英文：仍然保留原文（内容对画布有用），只记一条提示，不再拒收。
      warning = "区域描述只有中文；已保留原文，建议重新扩写为英文";
      result.text = [result.text, result.description]
        .filter(Boolean)
        .join("\n")
        .slice(0, 4000);
      repaired = true;
    } else {
      result.description = split.description;
      result.text = [result.text, ...split.cjk]
        .filter(Boolean)
        .join("\n")
        .slice(0, 4000);
      repaired = true;
    }
  }
  standaloneCaption(result.description);
  if (character) {
    const canonical = creationCharacterTag(character);
    if (!result.description.includes(canonical))
      result.description = canonical + ", " + result.description;
    result.tags = [
      ...new Set(
        [canonical, ...character.trigger.split(","), ...result.tags]
          .map(tagKey)
          .filter(Boolean),
      ),
    ].slice(0, 100);
  }
  return { ...result, repaired, warning };
}
