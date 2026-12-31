import { lookupToolkitTag,normalizeTaxonomyTag } from "./tag-taxonomy";
import refinement from "./tag-taxonomy-resource/tk-danbooru-oc-refinement-v1.json";
import type { WdFilter } from "./wd-filter";
import { classifyCardTag, type CardTag, type CardTagPreview } from "./oc-card-tags";
import type { CharacterReference, Project } from "./model";
import { mainTagSource, localGraphPlan, type GraphEvidence, type GraphRole, type LocalGraphSource } from "./prompt-graph";
import { directionOf } from "./person-binding";
import { tagKey, characterTags } from "./wd14-result";

type Tags = { tags: string[]; characters: string[] };
export function filterWd14(data:Tags,filter:WdFilter){
  const excluded=new Set(filter.exclude.split(/[,，、\n]/).map(normalizeTaxonomyTag));
  const names=new Set(data.characters.map(normalizeTaxonomyTag));
  const keep=(tag:string)=>{
    const key=normalizeTaxonomyTag(tag);
    if(excluded.has(key))return false;
    const category=names.has(key)?"identity.character":key.startsWith("rating:")?"meta":lookupToolkitTag(key)?.toolkitCategory??"unknown";
    return !filter.off.includes(refinement.toolkitBaseCategories.indexOf(category));
  };
  return {tags:data.tags.filter(keep),characters:data.characters.filter(keep)};
}
export type ReadImage = (image: Extract<GraphEvidence,{kind:"image"}>)=>Promise<Tags>;
export type ReadPortrait = (character:CharacterReference)=>Promise<Tags>;
const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const countTag = /^(?:\d+(?:girls?|boys?|others?)|multiple_(?:girls|boys|others)|solo|solo_focus)$/i;
const families: Partial<Record<GraphRole,RegExp>> = {
  character: /(?:hair|eye|pupil|eyebrow|eyelash|ear|horn|tail|fang|freckle|mole|skin|complexion|face|body|height|build|muscle|species|facial_mark|creature|pokemon|heterochromia|blush|\d+(?:girl|boy|other))/i,
  clothes: /(?:dress|shirt|skirt|sleeve|uniform|jacket|coat|sock|shoe|boot|glove|ribbon|tie|hat|cap|hood|vest|pant|shorts|stocking|tights|legging|leotard|swimsuit|cape|cloak|armor|suit|belt|collar|bow|bonnet|headdress|hairband|necklace|bracelet|earring|jewelry|choker|scarf|apron|kimono|ob[i]|cardigan|sweater|clothing|outfit|costume|frill|lace|corset|sandal|gown|bikini|bloomers|sailor|suspenders|bag|purse|backpack|headwear|footwear|headphones)/i,
  action: /(?:stand|sit|kneel|crouch|walk|run|jump|lie|lying|lean|hold|reach|raise|lower|bend|cross|hug|carry|grip|point|wave|gesture|arm|hand|feet|leg|pose|facing|turn|head_tilt|looking|look_at|gaze|back_to|read|eat|drink|fight|dance|sleep)/i,
  expression: /(?:smil|laugh|frown|cry|tear|angr|surpris|blush|grin|pout|mouth|closed_eyes|open_eyes|wink|expression|emotion|annoy|sad|happy|serious|fear|embarrass|bored|fluster|shy|furrow|gaze|looking)/i,
  background: /(?:background|indoors|outdoor|room|window|wall|floor|ceiling|sky|cloud|mountain|forest|tree|plant|flower|grass|field|street|road|building|house|city|landscape|scenery|beach|sea|water|lake|river|ocean|snow|rain|space|star|sunset|sunrise|bedroom|classroom|cafe|shop|library|desk|door|furniture)/i,
  composition: /(?:view|shot|close.up|portrait|full_body|upper_body|cowboy_shot|perspective|angle|depth_of_field|foreshorten|cropped|focus|profile|wide|symmetry|composition|from_above|from_below|from_behind|from_side|dutch_angle|silhouette)/i,
  light: /(?:light|shadow|sunlight|moonlight|glow|reflection|backlit|rim_light|ambient|volumetric|dark|bright|sunbeam|lens_flare)/i,
};
const roleName:Record<GraphRole,string>={character:"角色",clothes:"服装",expression:"表情",action:"动作",background:"背景",composition:"构图",light:"光影",free:"其他",replacement:"角色替换"};
const personalPattern=/(?:hair_|_hair|eye_|_eyes|_eye|ear_|_ears|face|mouth|shirt|dress|jacket|skirt|sock|shoe|glove|hat|waist|necklace|hairband)/i;
const scoped=(tags:string[],role:GraphRole)=>families[role]?tags.filter(t=>{
  // Match at the start of a tag component, not any substring (creature is not eating).
  if(!new RegExp("(?:^|[_ (/-])"+families[role]!.source,"i").test(t))return false;
  if(role==="background"||role==="light")return !personalPattern.test(t);
  if(role==="action")return !/armband|handbag|handkerchief|handheld_bag|gloves|sleeves|legwear/i.test(t);
  if(role==="character")return !/hair_bow|hair_ribbon|hairband|hair_ornament|earring|eyewear/i.test(t);
  return true;
}):tags;
const uniq=(tags:string[])=>[...new Set(tags.map(t=>t.trim()).filter(Boolean))];
export type LocalTagLookup = (text:string)=>Promise<string|undefined>;
const instructionLike=/\b(?:replace|remove|change|transform|translate|rewrite|instead of|do not|don't|keep everything)\b/i;
const imperativeStart=/^(?:please\s+)?(?:write|design|generate|create|describe|draw|combine|fuse|blend|ensure|include|avoid|keep|use|make|output|return|refer to)\b/i;
// Instruction fields may contain plain tags as well as prose. Only accept plausible literal
// labels; exact dictionary hits work as usual, but mixed-language prose is not a translation.
const literalTag=(value:string)=>!instructionLike.test(value)&&!imperativeStart.test(value)&&
  /^[A-Za-z0-9][A-Za-z0-9_ ()'!+./:-]{0,150}$/.test(value)&&value.split(/\s+/).length<=7;
// A negative instruction scopes its whole list. Splitting on commas first would
// turn "不保留原有特征（尾巴，光环，翅膀）" into positive dictionary hits.
function instructionLabels(text:string){
  return text.split(/(?:[。！？;；\n]|[.!?](?=\s|$))/).map(sentence=>{
    const negative=/(?:不(?:要|应|得|保留|继承|包含|添加|输出|需要|使用|带有|出现)|禁止|禁词|负面(?:提示词)?[：:]|排除|避免|去掉|去除|删除|删去|移除|忽略|剔除|舍弃|\b(?:do not|don't|exclude|remove|avoid|without|never|negative prompt)\b)/i.exec(sentence);
    if(!negative)return sentence;
    const prefix=sentence.slice(0,negative.index);
    return prefix.slice(0,1+Math.max(prefix.lastIndexOf(","),prefix.lastIndexOf("，"),prefix.lastIndexOf("、")));
  }).join("\n");
}
async function localText(text:string,lookup?:LocalTagLookup,structured=false){
  const tags:string[]=[],skipped:string[]=[];
  for(const part of text.split(/[,，;；、\n。]+/).map(t=>t.trim()).filter(Boolean)){
    if(!cjk.test(part)){
      if(instructionLike.test(part)||(structured&&!literalTag(part)))skipped.push(part);
      else if(/[a-z0-9]/i.test(part))tags.push(tagKey(part));
      continue;
    }
    const translated=await lookup?.(part);
    if(translated && !cjk.test(translated) && /[a-z0-9]/i.test(translated)){tags.push(tagKey(translated));continue;}
    // A mixed-language chunk may contain intentional English tags. Preserve only literal English runs.
    const literal=structured?[]:part.match(/[A-Za-z0-9_][A-Za-z0-9_ ()'!+./:-]*/g)??[];
    tags.push(...literal.map(s=>s.trim()).filter(s=>s&&!instructionLike.test(s)).map(tagKey));
    skipped.push(part);
  }
  return {tags:uniq(tags),skipped};
}
const multiPerson=(tags:Tags)=>tags.characters.length>1 || tags.tags.some(t=>/^(?:[2-9]\d*(?:girls?|boys?|others?)|multiple_(?:girls|boys|others))$/i.test(tagKey(t))) ||
  (tags.tags.some(t=>/^1girl$/i.test(tagKey(t)))&&tags.tags.some(t=>/^1boy$/i.test(tagKey(t))));
function sourceCharacter(c:CharacterReference,role:GraphRole) {
  if(role==="character" || role==="replacement"){
    const count=c.features.filter(t=>countTag.test(tagKey(t)));
    // Exact canonical ID/trigger are authoritative. Clothes are separate auto-dress inputs.
    const identity=uniq([c.id,...c.trigger.split(",")].map(tagKey).filter(t=>/[a-z0-9]/i.test(t)&&!cjk.test(t)));
    return {tags:uniq([...identity,...scoped(c.features.map(tagKey),"character").filter(t=>!cjk.test(t)),...count]),names:identity.includes(tagKey(c.id))?[tagKey(c.id)]:[]};
  }
  if(role==="clothes"){
    // Animadex's legacy wardrobe split misses hoodie, apparel/accessory variants, etc.
    // Keep known curated outfit labels, and recover only actual clothes from feature tags.
    const denied=new Set([c.id,...c.trigger.split(",")].map(tagKey));
    return {tags:uniq([...c.outfit.map(tagKey),...scoped(c.features.map(tagKey),"clothes")].filter(t=>/[a-z0-9]/i.test(t)&&!cjk.test(t)&&!denied.has(t)&&!countTag.test(t))),names:[]};
  }
  return {tags:scoped([...c.features,...c.outfit].map(tagKey),role).filter(t=>!cjk.test(t)),names:[]};
}
/** Return the unfiltered source once, so editor and actual output cannot diverge.
 * Never silently mix stale visual library tags with a newly inferred portrait. */
export async function previewLocalCardTags(source:LocalGraphSource,readImage:ReadImage,readPortrait?:ReadPortrait,lookup?:LocalTagLookup,sceneOnly=false):Promise<CardTagPreview>{
  const tags=new Map<string,CardTag>(),warnings:string[]=[];
  if(source.problem)return {tags:[],warnings:[source.problem]};
  const role=source.role,identity=role==="character"||role==="replacement";
  const add=(values:string[],chars:string[]=[],works:string[]=[],defaults:string[]=[])=>{
    const hints={characters:chars.map(tagKey),copyrights:works.map(tagKey)};
    const suggested=new Set(defaults.map(tagKey));
    for(const value of values){
      const key=tagKey(value);
      if(!key||key.length>250||cjk.test(key)||!/[a-z0-9]/i.test(key))continue;
      const v=classifyCardTag(key,role,hints,suggested.has(key));if(sceneOnly)v.selectedByDefault=/^(?:background|composition|light)(?:[.]|$)/.test(v.category);
      const old=tags.get(key);
      if(old && old.selectedByDefault)v.selectedByDefault=true;
      if(!old || !old.category.startsWith("identity.") || v.category.startsWith("identity."))tags.set(key,v);
    }
  };
  for(const e of source.evidence){
    let char=e.kind==="character"?e.character:undefined;
    let ids=char?[char.id]:[],works=char&&char.series?[char.series]:[];
    if(char){
      // Trigger strings may contain extra appearance tags as well as a copyright.
      const visual=[...char.features,...char.outfit],canonical=uniq([char.id,...char.trigger.split(",")].map(tagKey).filter(Boolean));
      if(e.kind==="character"&&!e.usePortraitTags){
        add(uniq([...canonical,...visual]),ids,works,sourceCharacter(char,role).tags);continue;
      }
      add(canonical.filter(t=>t===tagKey(char!.id)||works.map(tagKey).includes(t)||classifyCardTag(t,role,{characters:ids,copyrights:works},false).category.startsWith("identity.")),ids,works,identity?canonical:[]);
    }
    try{
      if(e.kind==="text"){
        const actual=await localText(e.text,lookup),names=e.identityTags??[];
        add(actual.tags,names,[],identity||role==="free"?actual.tags:scoped(actual.tags,role));continue;
      }
      let data:Tags;
      if(e.kind==="image")data=await readImage(e);
      else{
        if(!e.character.thumb||!readPortrait)throw Error("这张卡没有可反推的人物预览");
        data=await readPortrait(e.character);
      }
      // Character tagger can guess the wrong character; keep it visible as provenance only
      // when the user selected a library identity. Never inject a different model guess.
      const predicted=data.characters.map(tagKey),values=uniq([...data.tags,...data.characters].map(tagKey));
      ids=uniq([...ids,...predicted]);
      add(char?values.filter(t=>!predicted.includes(t)||t===tagKey(char!.id)):values,ids,works,scoped(values,role));
    }catch(error){
      const msg=(error as Error).message||String(error);if(/已取消|被中断/.test(msg))throw error;warnings.push(msg);
    }
    if(e.kind==="image"&&e.text){const text=await localText(e.text,lookup);add(text.tags,[],[],scoped(text.tags,role));}
  }
  return {tags:[...tags.values()],warnings};
}
export async function composeLocalGraphTags(project:Project,id:string,readImage:ReadImage,readPortrait?:ReadPortrait,lookup?:LocalTagLookup){
  const plan=localGraphPlan(project,id);
  if(plan.problem)throw Error(plan.problem);
  const target=project.promptGraph.nodes.find(n=>n.id===id)!;
  const filter=(target.kind==="combine"||target.kind==="transform") && mainTagSource(project.promptGraph,target)!=="imported"?target.wdFilter:undefined;
  const cast=plan.sources.filter(s=>s.role==="character" || s.role==="replacement");
  const people=new Map(cast.map(s=>[s.edge.from,{tags:[] as string[],names:[] as string[],side:"",count:"",identitySeen:false}]));
  const global:string[]=[];const identityTags:string[]=[];const warnings:string[]=[];
  const rosterIdentity=new Set(cast.flatMap(source=>source.evidence.flatMap(e=>e.kind==="character"?[e.character.id,...e.character.trigger.split(",")].map(tagKey):[])));
  const display=(s:typeof plan.sources[number])=>project.promptGraph.nodes.find(n=>n.id===s.edge.from)?.label||"素材";
  const warn=(s:typeof plan.sources[number],reason:string)=>warnings.push((roleName[s.role]+"「"+display(s)+"」："+reason).slice(0,500));
  async function parse(text:string,where:string,kind:"card"|"request"|"preset"="card"){
    const result=await localText(kind==="card"?text:instructionLabels(text),lookup,kind!=="card");
    // Actual unavailable card input remains actionable. Stored instructions remain editable:
    // no result warning for normal WD14 not performing a semantic rewrite.
    if(kind==="card" && result.skipped.length && result.tags.length===0)
      warnings.push((where+"：没有匹配到英文或词典标签，原文已保留").slice(0,500));
    return result.tags;
  }
  const sceneTags=(tags:string[])=>uniq(["background","composition","light"].flatMap(r=>scoped(tags,r as GraphRole)));
  const cancel=(e:unknown)=>{if(/任务已取消|推理池已卸载/.test(String(e)))throw e;};

  // Start independent tag reads together, but compose in plan order. Shared images/portraits
  // are queried once even when referenced by multiple role cards. Rejections remain scoped.
  type Pending = Promise<{value:Tags}|{error:unknown}>;
  const pending=new Map<string,Pending>();
  const keyOf=(item:GraphEvidence)=>item.kind==="image"?JSON.stringify([item.assetId,item.crop??[0,0,1,1],item.imageTagSource??"wd14"]):item.kind==="character"?JSON.stringify([item.character.id,item.character.thumb]):"";
  const startRead=(item:GraphEvidence)=>{
    const key=keyOf(item);
    if(!pending.has(key)){
      const read=Promise.resolve().then(()=>item.kind==="image"?readImage(item):item.kind==="character"&&readPortrait?readPortrait(item.character):Promise.reject(Error("No portrait available")));
      pending.set(key,read.then(value=>({value}),error=>({error})));
    }
    return pending.get(key)!;
  };
  const readPrepared=async(item:GraphEvidence)=>{const r=await startRead(item);if("error" in r)throw r.error;return r.value};
  for(const s of plan.sources){
    if(s.problem || (s.edge.forPerson && !people.has(s.edge.forPerson)))continue;
    const identity=s.role==="character"||s.role==="replacement";
    for(const item of s.evidence){
      if(item.kind==="image")void startRead(item);
      else if(item.kind==="character" && item.character.thumb && readPortrait && (item.usePortraitTags===true || (!identity&&!sourceCharacter(item.character,s.role).tags.length)))void startRead(item);
    }
  }
  const isMain=(s:typeof plan.sources[number])=>(target.kind==="combine" || target.kind==="transform" && !!filter) && s.role==="free" && !s.edge.slot && s.edge.purpose!=="identity" && s.evidence.some(e=>e.kind==="image") && cast.length>0;
  for(const s of plan.sources){
    const person=people.get(s.edge.forPerson??(people.has(s.edge.from)?s.edge.from:""));
    // A standalone transform's role is extraction, not an additional cast member.
    const isIdentity=s.role==="character" || s.role==="replacement";
    if(person && isIdentity){
      const side=directionOf({index:0,name:"",target:s.edge.replaceTarget,point:s.edge.point}) ||
        (s.edge.point ? (s.edge.point[0]<1/3?"left":s.edge.point[0]>2/3?"right":"center"):"");
      if(s.edge.replaceTarget && !side)warn(s,"本地标签不能定位指定替换对象，已保留角色本身");
      person.side=side;
    }
    const bucket=person?.tags??global;
    const before=bucket.length;
    if(s.problem){warn(s,s.problem+"，已跳过此项");continue;}
    if(s.edge.forPerson && !person){warn(s,"对应角色未启用，已跳过此项");continue;}
    let optionalProblem="";
    for(const item of s.evidence){
      if(item.kind==="character"){
        const value=sourceCharacter(item.character,s.role);
        const forced=item.usePortraitTags===true;
        // When explicitly re-tagging, the chosen identity stays fixed but static library visual
        // features/outfits are replaced, never silently restored when WD14 can't run.
        const canonical=isIdentity?uniq([item.character.id,...item.character.trigger.split(",")].map(tagKey).filter(t=>/[a-z0-9]/i.test(t)&&!cjk.test(t))):[];
        let tags=forced?canonical:value.tags;
        if(forced || (!isIdentity && !tags.length && item.character.thumb)){
          try{
            if(!readPortrait || !item.character.thumb)throw Error("没有可反推的人物预览图");
            const result=await readPrepared(item);
            if(person && multiPerson(result))throw Error("该预览疑似有多个人物，请用单人物图");
            const names=new Set(result.characters.map(tagKey));
            const ordinary=result.tags.map(tagKey).filter(t=>!names.has(t)&&!rosterIdentity.has(t));
            const matched=scoped(ordinary,isIdentity?"character":s.role).filter(t=>isIdentity||!countTag.test(t));
            tags=uniq([...tags,...matched]);
            if(forced && !matched.length)optionalProblem="WD14 未识别到适用于本栏的标签";
          }catch(e){cancel(e);optionalProblem=(e as Error).message;}
        }
        bucket.push(...tags);identityTags.push(...value.names);if(person&&isIdentity)person.names.push(...value.names);
      }else if(item.kind==="text"){
        const tags=await parse(item.text,roleName[s.role]+"「"+display(s)+"」");
        const names=isIdentity?characterTags(item.identityTags??[],tags):[];
        bucket.push(...(isIdentity?tags:tags.filter(t=>!rosterIdentity.has(t))));if(person&&isIdentity)person.names.push(...names);identityTags.push(...names);
      }else{
        let chosen:string[]=[];
        try{
          const raw=await readPrepared(item);
          const filtered=filter && item.imageTagSource!=="imported" && s.role==="free" && !s.edge.slot;
          const result=filtered?filterWd14(raw,filter):raw;
          const names=uniq(result.characters.map(tagKey)).filter(t=>result.tags.map(tagKey).includes(t));
          const named=new Set(names);
          const ordinary=result.tags.map(tagKey).filter(t=>!named.has(t)&&!rosterIdentity.has(t));
          if(filtered)chosen=uniq([...names,...ordinary]);
          else if(isMain(s)||(s.role==="free"&&cast.length&&!person))chosen=sceneTags(ordinary);
          else if(isIdentity){
            chosen=uniq([...names,...scoped(ordinary,"character")]);
            identityTags.push(...names);if(person)person.names.push(...names);
          }else chosen=scoped(ordinary,s.role);
        }catch(e){
          cancel(e);
          optionalProblem=(e as Error).message;
          // Missing source/model only removes this optional evidence; other cards can still compose.
        }
        bucket.push(...chosen);
        if(item.text){
          const supplied=(await parse(item.text,roleName[s.role]+"「"+display(s)+"」")).filter(t=>isIdentity||!rosterIdentity.has(t));
          const limited=isMain(s)||(s.role==="free"&&cast.length&&!person)?sceneTags(supplied):scoped(supplied,s.role);
          bucket.push(...limited);
        }
      }
    }
    for(const instruction of s.presets??[])bucket.push(...(await parse(instruction,roleName[s.role]+"默认要求","preset")).filter(t=>isIdentity||!rosterIdentity.has(t)));
    for(const instruction of s.instructions)bucket.push(...(await parse(instruction,roleName[s.role]+"「"+display(s)+"」的本次要求","request")).filter(t=>isIdentity||!rosterIdentity.has(t)));
    if(isIdentity && person && bucket.length>before)person.identitySeen=true;
    if(bucket.length===before){
      const reason=optionalProblem || (s.edge.autoDress && s.role==="clothes"?"未检测到服饰":"没有识别到适用于本栏的标签，可更换图或调整 WD14 阈值");
      warn(s,reason+"，已跳过此项");
    }else if(optionalProblem)warn(s,optionalProblem+"，已保留该卡已有的有效标签");
  }
  for(const instruction of plan.presets??[])global.push(...(await parse(instruction,"默认要求","preset")).filter(t=>!rosterIdentity.has(t)));
  for(const instruction of plan.instructions)global.push(...(await parse(instruction,"本次要求","request")).filter(t=>!rosterIdentity.has(t)));
  const append=filter?.append.split(/[,，、\n]+/).map(t=>t.trim()).filter(Boolean)??[];
  const lines:string[]=[];
  if(people.size){
    const counts:Record<string,number>={girl:0,boy:0,other:0};
    let known=0;
    for(const p of people.values()){
      if(!p.identitySeen)continue;
      const flags=["girl","boy","other"].filter(v=>p.tags.some(t=>tagKey(t)==="1"+v));
      if(flags.length===1){counts[flags[0]]++;known++}
      const side=p.side==="center"?"in_the_center":p.side?"on_the_"+p.side:"";
      const tags=uniq([...p.names,side,...p.tags.filter(t=>!countTag.test(t) && t!=="no_humans")]);
      if(!tags.length)continue;
      lines.push(tags.join(", "));
    }
    const aggregate=uniq(global.filter(t=>!countTag.test(t)));
    const explicitCounts=known>0?Object.keys(counts).filter(k=>counts[k]).map(k=>String(counts[k])+k+(counts[k]>1?"s":"")):uniq(global.filter(t=>countTag.test(t)));
    if(explicitCounts.length || aggregate.length)lines.push(uniq([...explicitCounts,...aggregate]).join(", "));
  }else if(global.length)lines.push(uniq(global).join(", "));
  const seen=new Set(lines.flatMap(line=>line.split(",").map(tagKey)));
  const additions=append.filter(t=>{const key=tagKey(t);if(seen.has(key))return false;seen.add(key);return true;});
  if(additions.length)lines.push(additions.join(", "));
  const text=lines.join(people.size?"\n":", ");
  if(!text.trim())throw Error(warnings.length?warnings[0]:"没有可生成的英文标签；请添加角色、引用图或标签卡");
  return {text,identityTags:uniq(identityTags).slice(0,32),model:"本地 WD14 / 标签组合",...(warnings.length?{warnings:uniq(warnings).slice(0,40)}:{})};
}
