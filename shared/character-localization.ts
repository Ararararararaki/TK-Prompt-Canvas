import workNames from "./character-series-zh";
import type { CharacterReference } from "./model";
const names: Record<string,string> = workNames;
const workKey = (s:string) => s.trim().toLowerCase().replace(/_/g," ").replace(/\s+/g," ");
const alternatives: Record<string,string[]> = {
  pokemon:["神奇宝贝","口袋妖怪"], touhou:["东方","东方系列"], "blue archive":["碧蓝档案","BA"],
  "kantai collection":["舰队收藏","舰C"], "fate/grand order":["FGO","命运冠位指定"],
  "honkai: star rail":["星穹铁道","星铁"], "goddess of victory: nikke":["胜利女神","妮姬"],
  "girls' frontline":["少女前线"], "umamusume":["马娘"], "wuthering waves":["鸣潮"],
};
export const seriesChinese = (series:string) => Object.hasOwn(names,workKey(series)) ? names[workKey(series)] : "";
// Raw series remains the canonical query/filter value; the Chinese label is never persisted as identity.
export const seriesLabel = (series:string,bilingual=false) => {
  const zh=seriesChinese(series);
  return zh && bilingual ? zh+" · "+series : zh || series;
};
export const seriesSearchNames = (series:string) => [series,seriesChinese(series),...(alternatives[workKey(series)] ?? [])].filter(Boolean);
export const seriesQueryMatch = (series:string,query:string) => seriesSearchNames(series).some(n=>workKey(n)===workKey(query));
export function canonicalSeriesQuery(query:string) {
  const matches=Object.keys(names).filter(key=>seriesQueryMatch(key,query));
  return matches.length===1?matches[0]:query;
}
export const characterLabel = (ref:CharacterReference) => ref.localizedName || ref.name;
