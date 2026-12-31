import refinement from "./tag-taxonomy-resource/tk-danbooru-oc-refinement-v1.json";
import works from "./character-series-zh";

export type TagCategory = string;
export type TagClassification = {
  tag: string;
  category: TagCategory;
  label: string;
  parent: string;
  source: "exact" | "rule" | "hint" | "unknown";
  /** A demonstrably single-valued feature, not simply a broad category. */
  exclusiveSlot?: string;
  exclusiveValue?: string;
  /** Source metadata remains inspectable even after refining the original 20 buckets. */
  toolkitCategory?: string;
  officialCategory?: number;
};
export type TagClassificationHints = {
  characters?: readonly string[];
  copyrights?: readonly string[];
  artists?: readonly string[];
};
export const TAG_CATEGORIES: readonly {id:TagCategory;label:string;parent:string}[] = refinement.categories;
const categories = new Map(TAG_CATEGORIES.map(c=>[c.id,c]));
const overrides: Record<string,TagCategory> = refinement.overrides;
const rules = refinement.rules.map(rule=>({
  ...rule,
  regex: new RegExp(rule.pattern, "u"),
  // A wildcard vocabulary suffix is evidence only for a known toolkit tag;
  // unsupported arbitrary strings stay UNKNOWN unless a precise rule/alias applies.
  precise: !rule.pattern.includes("[a-z0-9'-]+_"),
}));
const exclusives = new Map<string,{slot:string;value:string;category:string}>();
for (const rule of refinement.exclusives) {
  for (const [value, aliases] of Object.entries(rule.values)) {
    for (const alias of aliases) {
      if (typeof alias === "string") exclusives.set(alias,{slot:rule.slot,value,category:rule.category});
    }
  }
}
const headwear = new Map<string,string>();
for (const [form, aliases] of Object.entries(refinement.headwearForms)) for(const alias of aliases) headwear.set(alias,form);
const headwearModifier=new RegExp(refinement.headwearModifierPattern,"u");
const headwearSuffix=[...headwear.entries()].sort((a,b)=>b[0].length-a[0].length);
const headwearForm=(t:string)=>headwear.get(t)??headwearSuffix.find(([alias])=>t.endsWith("_"+alias)&&t.slice(0,-alias.length).replace(headwearModifier,"")==="")?.[1];
const garmentForms = new Map<string,{form:string;category:string}>();
for(const [form,data] of Object.entries(refinement.garmentColorSlots)) for(const alias of data.forms)garmentForms.set(alias,{form,category:data.category});
const garmentColors:Record<string,string>=refinement.garmentColors;
function garmentColor(t:string){
  const split=t.indexOf("_"); if(split<0)return;
  const color=garmentColors[t.slice(0,split)],garment=garmentForms.get(t.slice(split+1));
  if(color&&garment)return {category:garment.category,slot:garment.category+"."+garment.form+".color",value:color};
}
const officialIdentity:Record<number,TagCategory> = {1:"identity.artist",3:"identity.copyright",4:"identity.character",5:"meta"};
/** Normalise to canonical Danbooru underscore form (Toolkit stores spaces). */
export function normalizeTaxonomyTag(input:string){
  let t=input.trim().toLowerCase().replace(/\\/g,"");
  // WD14 escape syntax is not part of the tag. Unwrap only a valid weighted tag,
  // without stripping the (series) qualifier of character/artist names.
  const weighted=t.match(/^\((.+):[+-]?\d+(?:\.\d+)?\)$/u)??t.match(/^(.+):[+-]?\d+(?:\.\d+)?$/u);
  if(weighted)t=weighted[1].trim();
  return t.replace(/\s+/g,"_");
}
export type ToolkitTagRecord = {toolkitCategory:string;officialCategory:number;semanticHint?:TagCategory};
const titles=new Set(Object.keys(works).map(normalizeTaxonomyTag));
const names=new Set(["hakurei_reimu","kirisame_marisa","flandre_scarlet","plana_(blue_archive)","hatsune_miku","suzuran_(arknights)","remilia_scarlet","izayoi_sakuya","kochiya_sanae","reisen_udongein_inaba","cirno","konpaku_youmu","patchouli_knowledge","alice_margatroid"]);
function identity(t:string):ToolkitTagRecord|undefined {
  if(names.has(t)||titles.has(t.match(/^[^()]+_\(([a-z0-9_:-]+)\)$/)?.[1]??""))return {officialCategory:4,toolkitCategory:"identity.character"};
  if(titles.has(t))return {officialCategory:3,toolkitCategory:"identity.copyright"};
  if(t==="dairi")return {officialCategory:1,toolkitCategory:"identity.artist"};
}
export function lookupToolkitTag(input:string):ToolkitTagRecord|undefined {
  const tag=normalizeTaxonomyTag(input);
  const known=identity(tag);
  if(known)return known;
  const c=classifyTag(tag).category;
  if(c==="unknown")return;
  const parent:Record<string,string>={hair:"hair.other",eyes:"face.features",face:"face.features",body:"body.features",species:"species.features",apparel:"apparel.other",accessories:"apparel.other",composition:"composition",expression:"expression",pose:"pose",light:"background",background:"background",object:"object",meta:"meta"};
  return {toolkitCategory:refinement.toolkitBaseCategories.includes(c)?c:parent[c.split(".")[0]]??"unknown",officialCategory:0};
}
const cache=new Map<string,TagClassification>();
const byHint=(t:string,values?:readonly string[])=>values?.some(a=>normalizeTaxonomyTag(a)===t)??false;
const isAction=/^(?:(?:holding|grabbing|gripping|adjusting|lifting|pulling|pushing|touching|hugging|carrying|removing|putting_on)\b|(?:holding|grabbing|gripping|adjusting|lifting|pulling|pushing|touching|hugging|carrying|removing|putting_on)_|hand(?:s)?_(?:on|in|behind|over|under|holding)_)/u;
const metaText=/^(?:watermark|signature|artist_name|speech_bubble|thought_bubble|artist_signature|web_address|logo|commentary|commentary_request|translation_request|(?:[a-z]+_)+username)$/u;
function make(t:string,category:TagCategory,source:TagClassification["source"],record?:ToolkitTagRecord):TagClassification{
  const info=categories.get(category)??categories.get("unknown")!;
  let exclusive=exclusives.get(t);
  if(!exclusive && (category==="hair.color"||category==="eyes.color")){
    // "dark blue hair" refines blue; it is not a second, incompatible hair colour.
    let normalized=t.replace(/^(?:light|dark|bright|pale)_/u,"");
    normalized=normalized.replace(/-haired$/u,"_hair");
    exclusive=exclusives.get(normalized);
  }
  if(!exclusive){const garment=garmentColor(t);if(garment?.category===category)exclusive=garment;}
  if(!exclusive && category==="accessories.head"){
    // Prefer exact form ("straw_hat") before stripping colour/material adjectives.
    const form=headwearForm(t);
    if(form)exclusive={slot:"accessories.head.form",value:form,category};
  }
  return {tag:t,category:info.id,label:info.label,parent:info.parent,source,
    ...(record?{toolkitCategory:record.toolkitCategory,officialCategory:record.officialCategory}:{}),
    ...(exclusive?.category===info.id?{exclusiveSlot:exclusive.slot,exclusiveValue:exclusive.value}:{})};
}
function knownClassification(t:string):TagClassification {
  const record=identity(t);
  const official=record?officialIdentity[record.officialCategory]:undefined;
  // Authoritative Danbooru categories (character/copyright/artist) always win
  // over spelling, e.g. a character called "Long Hair" cannot be hair length.
  if(official && official!=="meta")return make(t,official,"exact",record);
  // Text and explicit censor labels remain separately filterable even official meta.
  const exact=overrides[t];
  if(exact && (!official || exact.startsWith("meta")))return make(t,exact,exact==="unknown"?"unknown":"rule",record);
  if(official==="meta")return make(t,metaText.test(t)?"meta.text":"meta","exact",record);
  if(!t||t.length>300)return make(t,"unknown","unknown",record);
  if(isAction.test(t)) return make(t,"pose","rule",record);
  if(headwearForm(t)||/^(?:hat|cap|hood|headwear)$/.test(t.replace(headwearModifier,"")))return make(t,"accessories.head","rule",record);
  const garment=garmentColor(t);if(garment)return make(t,garment.category,"rule",record);
  for(const rule of rules) {
    if(rule.regex.test(t)){
      return make(t,rule.category,"rule",record);
    }
  }
  if(record?.semanticHint&&record.semanticHint!=="unknown")return make(t,record.semanticHint,"exact",record);
  if(record&&record.toolkitCategory!=="unknown"){
    // Source legacy coarse categories have stable fallbacks; do not invent finer
    // claims for words whose meaning cannot be matched to a precise subcategory.
    return make(t,record.toolkitCategory,"exact",record);
  }
  return make(t,"unknown","unknown",record);
}
export function classifyTag(input:string,hints?:TagClassificationHints):TagClassification{
  const t=normalizeTaxonomyTag(input);
  // A known character supplied by the actual tagger/selected library record is
  // a reliable identity even if it isn't covered by the historical corpus.
  // Explicit hint classification is never put in the context-free cache.
  if(hints){
    if(byHint(t,hints.characters))return make(t,"identity.character","hint");
    if(byHint(t,hints.copyrights))return make(t,"identity.copyright","hint");
    if(byHint(t,hints.artists))return make(t,"identity.artist","hint");
  }
  const hit=cache.get(t);
  if(hit)return hit;
  const found=knownClassification(t);
  if(cache.size>=8192)cache.delete(cache.keys().next().value!);
  cache.set(t,found);
  return found;
}
export const MULTICOLOR_HAIR_TAGS: ReadonlySet<string> = new Set(refinement.multiColorMarkers.hair);
export const MULTICOLOR_EYE_TAGS: ReadonlySet<string> = new Set(refinement.multiColorMarkers.eyes);
