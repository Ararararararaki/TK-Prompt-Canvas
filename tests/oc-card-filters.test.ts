import {expect,test,vi} from "vitest";
import {emptyProject,characterReferenceSchema,projectSchema} from "../shared/model";
import {createGraphNode,graphNodeStatus,graphTask,localGraphPlan,usesLocalTagOutput} from "../shared/prompt-graph";
import {composeLocalGraphTags,previewLocalCardTags} from "../shared/local-compose";
import {classifyCardTag,combineOriginalTraits} from "../shared/oc-card-tags";
const char=(id:string,features:string[])=>({...createGraphNode("reference",0,0),label:id,source:{kind:"character" as const,character:characterReferenceSchema.parse({id,name:id,series:"touhou",trigger:id+", touhou",features,outfit:[],source:"local",thumb:"https://example.invalid/"+id})}});
const a=char("flandre_scarlet",["1girl","red eyes","short hair","mob cap","wings","blonde hair"]);
const b=char("kirisame_marisa",["1girl","yellow eyes","long hair","witch hat","single braid","blonde hair"]);
const img=vi.fn(async()=>({tags:[],characters:[]}));
test("legacy OC and per-card choices no longer override LLM or block local tags",async()=>{
 const p=emptyProject(),g={...createGraphNode("combine",0,0),ocFusion:true};
 p.promptGraph={nodes:[a,b,g],edges:[{from:a.id,to:g.id,slot:"character",tagFilter:{categories:[]}},{from:b.id,to:g.id,slot:"character"}]};
 expect(usesLocalTagOutput(p,g)).toBe(false);
 const local={...g,promptOptions:{llm:false}};
 p.promptGraph.nodes=[a,b,local];
 expect(usesLocalTagOutput(p,local)).toBe(true);
 const r=await composeLocalGraphTags(p,g.id,img);
 expect(r.text).toContain("flandre_scarlet");expect(r.text).toContain("kirisame_marisa");
});
test("preview is per-card, returns actual WD14 or static selected on this wire, not from another group, supports muted edit",async()=>{
 const p=emptyProject(),g=createGraphNode("combine",0,0),h=createGraphNode("combine",0,0);
 p.promptGraph={nodes:[a,g,h],edges:[{from:a.id,to:g.id,slot:"character",muted:true,usePortraitTags:true},{from:a.id,to:h.id,slot:"character",usePortraitTags:false}]};
 const read=vi.fn(async()=>({tags:["1girl","green_eyes","very_long_hair","other_(fixture)"],characters:["other_(fixture)"]}));
 const result=await previewLocalCardTags(localGraphPlan(p,g.id,a.id).sources[0],img,read);
 expect(result.tags.map(t=>t.tag)).toContain("green_eyes");expect(result.tags.map(t=>t.tag)).not.toContain("red_eyes");expect(result.tags.map(t=>t.tag)).not.toContain("other_(fixture)");
 const still=await previewLocalCardTags(localGraphPlan(p,h.id,a.id).sources[0],img,read);expect(still.tags.map(t=>t.tag)).toContain("red_eyes");expect(read).toHaveBeenCalledTimes(1);
});
test("oc interaction preserves distinct colors when a deliberately mixed trait is selected",()=>{
 const tags=["red_hair","blue_hair","multicolored_hair"].map(tag=>({tag:classifyCardTag(tag,"character",{},true),rank:3,card:"explicit"}));
 const text=combineOriginalTraits(tags).text;expect(text).toContain("red_hair");expect(text).toContain("blue_hair");
});
test("explicit multicolored dress or mismatched pupils preserve components, not unrelated conflicting garments",()=>{
 const rows=["red_dress","blue_dress","multicolored_dress","red_skirt","blue_skirt","heart-shaped_pupils","star-shaped_pupils","mismatched_pupils"].map(tag=>({tag:classifyCardTag(tag,"free",{},true),rank:3,card:"explicit"}));
 const tokens=combineOriginalTraits(rows).text.split(", ");for(const tag of ["red_dress","blue_dress","multicolored_dress","red_skirt","heart-shaped_pupils","star-shaped_pupils","mismatched_pupils"])expect(tokens).toContain(tag);expect(tokens).not.toContain("blue_skirt");
});
