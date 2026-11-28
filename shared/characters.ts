import { z } from "zod";
import type { Asset, CharacterReference } from "./model";
import { tagKey } from "./wd14-result";
export const CHARACTER_LIBRARY = "Animadex 人物库";
export const characterBrowseSchema = z.object({
  query: z.string().trim().max(160).default(""),
  series: z.string().max(500).default(""),
  offset: z.number().int().min(0).max(100000).default(0),
  limit: z.number().int().min(1).max(60).default(40),
  online: z.boolean().default(false),
  auto: z.boolean().default(false),
});
export type CharacterBrowse = z.infer<typeof characterBrowseSchema>;
export type CharacterPage = {
  items: { key: string; character: CharacterReference }[];
  total: number;
  offset: number;
  limit: number;
  series: { name: string; count: number }[];
  status: "ready" | "empty" | "offline" | "error";
  messages: string[];
  source: string;
};
export type CharacterPlacement = {
  character: CharacterReference;
  asset: Asset | null;
  warning?: string;
};
export const characterSourceLabel: Record<
  CharacterReference["source"],
  string
> = {
  danbooru: "Danbooru",
  animadex: "Animadex 在线",
  local: "本地人物库",
  manual: "手动录入",
};
export function characterPrompt(character: CharacterReference) {
  const tags = [
    ...new Set(
      [
        character.id,
        ...character.trigger.split(","),
        ...character.features,
        ...character.outfit,
      ]
        .map(tagKey)
        .filter(Boolean),
    ),
  ];
  return { description: tags.join(", "), tags };
}
export type CharacterSearch = {
  results: CharacterReference[];
  status: "ready" | "empty" | "offline" | "error";
  messages: string[];
  localFile?: string;
  evidence?: ResearchEvent[];
};
export type ResearchSource = { url: string; title: string; snippet: string };
export type ResearchEvent = {
  tool: "danbooru" | "animadex" | "web_search";
  query: string;
  sources: ResearchSource[];
  characterIds: string[];
  error?: string;
};
export function replacementQuery(instruction: string): string {
  const match =
    instruction.match(
      /(?:换(?:人|角色)?成|换为|替换为|替换成|改成|变成)\s*[“"「]?([^，。；\n”"」]{1,80}?)(?=\s*(?:，|。|；|\n|”|"|」|并(?:且)?|同时|保持|保留|$))/i,
    ) ?? instruction.match(/\breplace\b.+?\bwith\s+["']?([^,.;\n"']{1,80})/i);
  return match?.[1].trim() ?? "";
}
