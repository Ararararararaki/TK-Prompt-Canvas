import { classifyTag, MULTICOLOR_HAIR_TAGS, MULTICOLOR_EYE_TAGS } from "./tag-taxonomy";
import { tagKey } from "./wd14-result";
import type { GraphEdge, GraphRole } from "./prompt-graph";

/** Labels without the reference image are the public value of a filter; raw data stays local. */
export type CardTag = {tag:string;category:string;selectedByDefault:boolean;exclusiveSlot?:string;exclusiveValue?:string};
export type CardTagPreview={tags:CardTag[];warnings:string[];tokenInfo?:string};
export type CardTagFilter=NonNullable<GraphEdge["tagFilter"]>;
export const ocIdentity=(c:string)=>c.startsWith("identity.")||c==="subject.count";
export function classifyCardTag(tag:string,role:GraphRole,hints:{characters?: readonly string[];copyrights?:readonly string[]},legacy:boolean):CardTag{
  const k=tagKey(tag),cl=classifyTag(k,hints),c=cl.category;
  const character=role==="character"||role==="replacement";
  // When the taxonomy has better evidence than the old substring heuristic (e.g. wings,
  // hair bows), use its actual category. The source's own wardrobe remains authoritative.
  const defaults=character ? /^(?:identity\.|subject\.|hair\.|eyes\.|face\.|body\.|species\.)/.test(c)
    :role==="clothes"?/^(?:apparel|accessories)(?:\.|$)/.test(c)
    :role==="expression"?/^(?:expression|gaze)(?:\.|$)/.test(c)
    :role==="action"?/^(?:action|pose)(?:\.|$)/.test(c)
    :role==="free"?true:c===role||c.startsWith(role+".");
  return {tag:k,category:c,selectedByDefault:defaults || (legacy && (c==="unknown"||role==="clothes")),
    ...(cl.exclusiveSlot?{exclusiveSlot:cl.exclusiveSlot,exclusiveValue:cl.exclusiveValue??k}:{})};
}
export function selectionRank(t:CardTag,filter?:CardTagFilter){
  if(filter?.excludeTags?.includes(t.tag))return 0;
  if(filter?.includeTags?.includes(t.tag))return 3;
  if(filter?.categories!==undefined)return filter.categories.includes(t.category)?2:0;
  return t.selectedByDefault?1:0;
}
type Contribution={tag:CardTag;rank:number;card:string};
export function combineOriginalTraits(rows:Contribution[], rawCounts:readonly string[]=[]){
  const dropped:string[]=[];
  const winners=new Map<string,Contribution>(),seen=new Set<string>();
  const visual=rows.filter(r=>r.rank>0&&!ocIdentity(r.tag.category)&&
    !/^(?:\d+(?:girls?|boys?|others?|people|persons?)|multiple_(?:girls|boys|others|people)|solo(?:_focus)?|group|no_humans)$/.test(r.tag.tag));
  const explicitMixes=new Set(visual.filter(r=>r.rank>=2).map(r=>r.tag.tag));
  const mixedSlots=new Set<string>();
  for(const t of explicitMixes){
    if(MULTICOLOR_HAIR_TAGS.has(t))mixedSlots.add("hair.color");
    if(MULTICOLOR_EYE_TAGS.has(t))mixedSlots.add("eyes.color");
    if(t==="mismatched_pupils")mixedSlots.add("eyes.pupil.shape");
    const match=/^(?:multicolored|multicolor|two-tone|two_tone|rainbow|gradient)_(.+)$/.exec(t);
    if(match){const slot=classifyTag("red_"+match[1]).exclusiveSlot;if(slot?.startsWith("apparel.")||slot?.startsWith("accessories."))mixedSlots.add(slot);}
  }
  const mixSlot=(r:Contribution)=>r.tag.exclusiveSlot&&!mixedSlots.has(r.tag.exclusiveSlot)?r.tag.exclusiveSlot:undefined;
  for(const row of [...visual].sort((a,b)=>b.rank-a.rank)){
    const {tag,card}=row,slot=mixSlot(row);if(!slot)continue;
    const prior=winners.get(slot);
    if(!prior)winners.set(slot,row);
    else if(prior.rank===row.rank && prior.card===card &&
      ((prior.tag.tag==="long_hair" && tag.tag==="very_long_hair") ||
       (prior.tag.tag==="short_hair" && tag.tag==="very_short_hair")))winners.set(slot,row);
    else if(prior.rank===row.rank && prior.card===card && prior.tag.tag==="very_"+tag.tag)continue;
    else if(prior.tag.tag!==tag.tag && prior.tag.exclusiveValue!==tag.exclusiveValue){
      const msg=prior.card+" 的 "+prior.tag.tag+" 优先于 "+card+" 的 "+tag.tag;
      if(!seen.has(msg)){seen.add(msg);dropped.push(msg);}
    }
  }
  const tags=[...new Set(visual.filter(r=>!mixSlot(r)||winners.get(mixSlot(r)!)?.tag.tag===r.tag.tag).map(r=>r.tag.tag))];
  if(!tags.length)return {text:"",warnings:[]};
  const sexes=[...new Set(rawCounts.map(tagKey).map(t=>t==="1girl"?"1girl":t==="1boy"?"1boy":"").filter(Boolean))];
  return {text:[...(sexes.length===1?[sexes[0]]:[]),"solo",...tags].join(", "), warnings:dropped.length?["OC 冲突取舍："+dropped.slice(0,12).join("；")+(dropped.length>12?"；另 "+(dropped.length-12)+" 项":"")]:[]};
}
