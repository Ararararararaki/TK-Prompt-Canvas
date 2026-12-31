import {replaceCharacterOff} from "../shared/wd-filter";
import { expect,test,vi } from "vitest";
import path from "node:path";
import os from "node:os";
import fs from "node:fs/promises";
import sharp from "sharp";
import {emptyProject,characterReferenceSchema,projectSchema} from "../shared/model";
import {createGraphNode,graphTask,graphNodeStatus,type PromptGraphNode} from "../shared/prompt-graph";
import {composeLocalGraphTags} from "../shared/local-compose";
import {AiService} from "../electron/ai";
import {AssetRegistry} from "../electron/assets";
const text=(value:string)=>({...createGraphNode("reference",0,0),source:{kind:"text" as const,text:value}});
test("negative prose cannot add dictionary tags, while explicit and detected tags survive",async()=>{
 const p=emptyProject(),a=text("blue_sky"),g={...createGraphNode("combine",0,0),promptOptions:{llm:false},
   instruction:"微笑，不保留任何原图角色特征(亚人，尾巴，光环，翅膀等)。禁词：文字，水印",taskNote:"sunlight, avoid horns, halo"};
 const dict:Record<string,string>={"尾巴":"tail","光环":"halo","微笑":"smile","水印":"watermark"};
 for(const ocFusion of [false,true]){
   p.promptGraph={nodes:[a,{...g,ocFusion}],edges:[{from:a.id,to:g.id}]};
   const run=async()=> (await composeLocalGraphTags(p,g.id,async()=>{throw Error()},undefined,async key=>dict[key])).text;
   expect(await run()).toBe("blue_sky, smile, sunlight");
   p.promptGraph.nodes=[{...a,source:{kind:"text",text:"tail"}},{...g,ocFusion,taskNote:"光环"}];
   expect(await run()).toContain("tail, smile, halo");
 }
});
test("WD14 main filter uses Toolkit categories, leaves manual additions and raw evidence intact",async()=>{
 const p=emptyProject(),img={...createGraphNode("reference",0,0),source:{kind:"image" as const,assetId:"main"}};
 const g={...createGraphNode("combine",0,0),instruction:"",promptOptions:{llm:false},wdFilter:{off:replaceCharacterOff,exclude:"blue sky",append:"new_character, blue_eyes, smile"}};
 p.assets=[{id:"main",hash:"example"} as typeof p.assets[number]];
 p.promptGraph={nodes:[img,g],edges:[{from:img.id,to:g.id}]};
 const raw={tags:["1girl","old_(example)","blonde_hair","red_eyes","tail","halo","smile","white_dress","blue_sky","rating:q"],characters:["old_(example)"]};
 const run=async()=> (await composeLocalGraphTags(p,g.id,async()=>raw)).text;
 expect(await run()).toBe("1girl, smile, white_dress, new_character, blue_eyes");
 expect(raw.tags).toContain("red_eyes");
 p.promptGraph.nodes=[img,{...g,imageTagSource:"imported"}];
 expect(await run()).toContain("red_eyes");expect(await run()).not.toContain("new_character");
});
const character=(id:string,hair:string,clothes:string)=>({...createGraphNode("reference",0,0),source:{kind:"character" as const,character:characterReferenceSchema.parse({id,name:id,series:"Fixture",trigger:id,features:["1girl",hair],outfit:[clothes],source:"manual"})}});
test("local composition binds actor wardrobe, action and expression separately, filters disabled/solo and keeps cache signatures",async()=>{
 const p=emptyProject(),a=character("alice_(fixture)","red_hair","white_dress"),b=character("bob_(fixture)","blue_hair","black_suit"),
   ac=text("red coat, red coat"),bc=text("green jacket"),aa=text("sitting"),ba=text("standing"),ae=text("smile"),be=text("frown"),bg=text("forest, forest"),off=text("unwanted"),g={...createGraphNode("combine",0,0),promptOptions:{llm:false,skill:"layout" as const},taskNote:"sunlight"};
 p.promptGraph={nodes:[a,b,ac,bc,aa,ba,ae,be,bg,off,g],edges:[
  {from:a.id,to:g.id,slot:"character",purpose:"identity",replaceTarget:"左侧"},
  {from:b.id,to:g.id,slot:"character",purpose:"identity",replaceTarget:"右侧"},
  {from:ac.id,to:g.id,slot:"clothes",forPerson:a.id},{from:bc.id,to:g.id,slot:"clothes",forPerson:b.id},
  {from:aa.id,to:g.id,slot:"action",forPerson:a.id},{from:ba.id,to:g.id,slot:"action",forPerson:b.id},
  {from:ae.id,to:g.id,slot:"expression",forPerson:a.id},{from:be.id,to:g.id,slot:"expression",forPerson:b.id},
  {from:bg.id,to:g.id,slot:"background"},{from:off.id,to:g.id,slot:"background",muted:true}
 ]};
 const read=vi.fn(async()=>{throw Error("no reference pictures");});
 const r=await composeLocalGraphTags(p,g.id,read),rows=r.text.split("\n");
 expect(rows).toEqual(["alice_(fixture), on_the_left, red_hair, red_coat, sitting, smile","bob_(fixture), on_the_right, blue_hair, green_jacket, standing, frown","2girls, forest, sunlight"]);
 expect(read).not.toHaveBeenCalled();
 const originalEdges=p.promptGraph.edges;
 p.promptGraph={...p.promptGraph,edges:[originalEdges[1],originalEdges[0],...originalEdges.slice(2)]};
 const reordered=await composeLocalGraphTags(p,g.id,read);
 expect(reordered.text.split("\n").slice(0,2)).toEqual([rows[1],rows[0]]);
 p.promptGraph={...p.promptGraph,edges:originalEdges};

 let signature=graphTask(p,g.id)!.signature;
 p.promptGraph={...p.promptGraph,nodes:p.promptGraph.nodes.map(n=>n.id===g.id?{...g,result:{...r,signature}}:n)};
 expect(graphNodeStatus(p,g.id)).toBe("ready");
 p.promptGraph={...p.promptGraph,edges:p.promptGraph.edges.map(e=>e.from===a.id?{...e,muted:true}:e)};
 const muted=await composeLocalGraphTags(p,g.id,read);
 expect(muted.text).not.toMatch(/alice|red_coat|sitting|smile|unwanted/);expect(muted.text).toContain("1girl");
 expect(graphTask(p,g.id)!.signature).not.toBe(signature);
 p.promptGraph={...p.promptGraph,nodes:p.promptGraph.nodes.map(n=>n.id===g.id?{...g,taskNote:"请换成蓝裙"}:n)};
 const nonblocking=await composeLocalGraphTags(p,g.id,read);expect(nonblocking.text).toContain("bob_(fixture)");expect(nonblocking.warnings??[]).toEqual([]);
 expect(projectSchema.safeParse(p).success).toBe(true);
});
test("local group uses raw image upstream, role-scoped tags and cached WD14 not LLM or API vault, and errors without evidence",async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),"tk-local-compose-")), registry=new AssetRegistry(dir), wd=vi.fn(async()=>({tags:["red_coat","smile","pink_hair","outdoors","1girl","other_(fixture)"],characters:["other_(fixture)"],scores:{},provider:"test",elapsed:1})), forbidden=vi.fn(async()=>{throw Error("LLM forbidden");}), vault={get:forbidden,set:forbidden} as any;
 const service=new AiService(dir,dir,registry,vault,{wd:{call:wd as any,stop(){}},llm:{call:forbidden as any,stop(){}}});
 try{
  const file=path.join(dir,"test.png");await sharp({create:{width:20,height:20,channels:3,background:"#123456"}}).png().toFile(file);const asset=await registry.register(file);
  const image={...createGraphNode("reference",0,0),source:{kind:"image" as const,assetId:asset.id}},ex={...createGraphNode("transform",0,0),role:"clothes" as const},ch=character("alice_(fixture)","red_hair","yellow_dress"),g={...createGraphNode("combine",0,0),promptOptions:{llm:false}};
  const p=emptyProject();p.assets=[asset];p.promptGraph={nodes:[image,ex,ch,g],edges:[{from:image.id,to:ex.id},{from:ex.id,to:g.id,slot:"clothes",forPerson:ch.id},{from:ch.id,to:g.id,slot:"character",purpose:"identity"}]};
  // Unready upstream transform must not block or invoke the LLM.
  expect(graphTask(p,g.id)).not.toBeNull();
  await service.saveConfig({...await service.config(),model:"",wdModel:"",source:"manual"});
  const partial=await service.runPromptGraphNode(p,g.id);expect(partial).toMatchObject({text:"alice_(fixture), red_hair\n1girl",warnings:[expect.stringContaining("请先选择模型")]});
  const model=path.join(dir,"test.onnx");await fs.writeFile(model,"test");await fs.writeFile(path.join(dir,"test.csv"),"test");
  await service.saveConfig({...await service.config(),wdModel:model});
  const a=await service.runPromptGraphNode(p,g.id);expect(a).toMatchObject({text:"alice_(fixture), red_coat, red_hair\n1girl",wd14:[{cached:false}]});
  expect(await service.runPromptGraphNode(p,g.id)).toMatchObject({wd14:[{cached:true}]});
  expect(wd).toHaveBeenCalledTimes(1);expect(forbidden).not.toHaveBeenCalled();
  // Existing import tags are still available, but no model must never silently select them.
  p.assets=[{...asset,metadata:{description:"",tags:["blue_jacket","forest"],category:"",layoutLabel:"object"}}];
  await service.saveConfig({...await service.config(),wdModel:""});
  expect(await service.runPromptGraphNode(p,g.id)).toMatchObject({text:"alice_(fixture), red_hair\n1girl"});
  p.promptGraph={...p.promptGraph,nodes:[image,ex,ch,{...g,imageTagSource:"imported"}]};
  expect(await service.runPromptGraphNode(p,g.id)).toMatchObject({text:"alice_(fixture), blue_jacket, red_hair\n1girl",wd14:[{origin:"imported",cached:false}]});
  expect(forbidden).not.toHaveBeenCalled();
 }finally{await service.stop();await fs.rm(dir,{recursive:true,force:true})}
});

test("cancelling local WD14 stops only its worker and releases the job, never falls through to LLM",async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),"tk-local-cancel-")),registry=new AssetRegistry(dir);
 let started!:()=>void,finish!:(error:Error)=>void;const began=new Promise<void>(ok=>started=ok);
 const forbidden=vi.fn(async()=>{throw Error("forbidden LLM")});
 const stop=vi.fn(()=>finish?.(Error("worker stopped")));
 const service=new AiService(dir,dir,registry,{get:forbidden,set:forbidden} as any,{
  wdFactory:()=>({stop,call:async()=>new Promise<any>((_,reject)=>{finish=reject;started()})}),
  llm:{call:forbidden as any,stop(){}}
 });
 try{
  const file=path.join(dir,"test.png");await sharp({create:{width:24,height:24,channels:3,background:"#654321"}}).png().toFile(file);const asset=await registry.register(file);
  const model=path.join(dir,"wd.onnx");await fs.writeFile(model,"fixture");await fs.writeFile(path.join(dir,"wd.csv"),"fixture");
  await service.saveConfig({...await service.config(),wdModel:model,model:""});
  const p=emptyProject(),n={...createGraphNode("reference",0,0),source:{kind:"image" as const,assetId:asset.id}},g={...createGraphNode("combine",0,0),promptOptions:{llm:false}};
  p.assets=[asset];p.promptGraph={nodes:[n,g],edges:[{from:n.id,to:g.id,slot:"free"}]};
  const result=service.runPromptGraphNode(p,g.id);
  const check=expect(result).rejects.toThrow("任务已取消");
  await began;
  expect(service.cancelLocalGraph("other-project",g.id)).toBe(false);
  expect(service.cancelLocalGraph(p.id,g.id)).toBe(true);await check;
  expect(stop).toHaveBeenCalledTimes(1);expect(forbidden).not.toHaveBeenCalled();
  expect(service.cancelLocalGraph(p.id,g.id)).toBe(false);
 }finally{await service.stop();await fs.rm(dir,{recursive:true,force:true})}
});

test("actual sparse library shape: hoodie feature, clotheless creature, default Chinese expansion, partial exact text translation, and portrait inference once",async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),"tk-library-portrait-")),registry=new AssetRegistry(dir);
 const portrait=path.join(dir,"portrait.png");await sharp({create:{width:32,height:32,channels:3,background:"#f0e233"}}).png().toFile(portrait);
 const dict=path.join(dir,"dictionary.json");await fs.writeFile(dict,JSON.stringify({"微笑":"smile","blue_sky":"蓝天"}));
 const readPortrait=vi.fn(async()=>portrait),wd=vi.fn(async()=>({tags:["pikachu","pokemon_(creature)","yellow_fur","sitting"],characters:["pikachu"],scores:{},provider:"fixture",elapsed:1}));
 const forbidden=vi.fn(async()=>{throw Error("LLM forbidden")});
 const service=new AiService(dir,dir,registry,{get:forbidden,set:forbidden} as any,{wd:{call:wd as any,stop(){}},llm:{call:forbidden as any,stop(){}}},undefined,{preview:readPortrait},async()=>dict);
 try{
  const model=path.join(dir,"wd.onnx");await fs.writeFile(model,"fixture");await fs.writeFile(path.join(dir,"wd.csv"),"fixture");
  await service.saveConfig({...await service.config(),model:"",wdModel:model});
  const ref=(id:string,name:string,features:string[])=>({...createGraphNode("reference",0,0),label:name,source:{kind:"character" as const,character:characterReferenceSchema.parse({id,name,series:id==="pikachu"?"Pokemon":"Hololive",trigger:id+", "+(id==="pikachu"?"pokemon":"hololive"),features,outfit:[],source:"local",thumb:"https://blobs.animadex.net/Outputs/"+id+".webp"})}});
  const gura=ref("gawr_gura","Gawr Gura",["1girl","blue eyes","blue hoodie"]), pika=ref("pikachu","Pikachu",["no humans","pokemon (creature)"]),clothes1={...gura,id:"gura-outfit"},clothes2={...pika,id:"pika-outfit"},action={...pika,id:"pika-action"};
  const g={...createGraphNode("combine",0,0),promptOptions:{llm:false,skill:"tags" as const},instruction:"进行自由创作，借鉴这些角色元素进行全新的具有设计感的OC制作, 微笑, lantern",taskNote:"蓝天, blue sky, 任意未知短语"};
  const p=emptyProject();
  p.promptGraph={nodes:[gura,pika,clothes1,clothes2,action,g],edges:[
   {from:gura.id,to:g.id,purpose:"identity"},{from:pika.id,to:g.id,purpose:"identity"},
   {from:clothes1.id,to:g.id,slot:"clothes",forPerson:gura.id,autoDress:true},
   {from:clothes2.id,to:g.id,slot:"clothes",forPerson:pika.id,autoDress:true},
   {from:action.id,to:g.id,slot:"action",forPerson:pika.id}
  ]};
  const r=await service.runPromptGraphNode(p,g.id);if("failure" in r)throw Error(r.failure.message);
  const parts=r.text.split("\n");expect(parts[0]).toContain("gawr_gura");expect(parts[0]).toContain("blue_hoodie");expect(parts[1]).toContain("pikachu");expect(parts[1]).toContain("pokemon_(creature)");expect(parts[1]).toContain("sitting");expect(parts[1]).not.toContain("hoodie");expect(parts[2]).toContain("smile");expect(parts[2]).toContain("lantern");expect(parts[2]).toContain("blue_sky");expect(parts[2]).not.toContain("任意");expect(r.text).not.toMatch(/\boc\b/i);
  expect(r.warnings?.join(" ")).toContain("Pikachu");expect(r.warnings?.join(" ")).not.toMatch(/未转换|扩写预设|默认要求/);
  expect(wd).toHaveBeenCalledTimes(1);expect(r.wd14).toHaveLength(1);expect(r.wd14?.[0].sourceName).toEqual("Pikachu");
  expect(forbidden).not.toHaveBeenCalled();
  const second=await service.runPromptGraphNode(p,g.id);expect(second).toMatchObject({wd14:[{cached:true}]});expect(wd).toHaveBeenCalledTimes(1);
  p.promptGraph={...p.promptGraph,nodes:p.promptGraph.nodes.map(n=>n.id===g.id?{...g,mutedSlots:["clothes"],taskNote:""}:n)};
  const disabled=await service.runPromptGraphNode(p,g.id);expect(disabled).toMatchObject({text:expect.stringContaining("pikachu")});if("failure" in disabled)throw Error(disabled.failure.message);
  expect(disabled.text).not.toContain("hoodie");expect((disabled.warnings??[]).join(" ")).not.toContain("服装");
  expect(forbidden).not.toHaveBeenCalled();
 }finally{await service.stop();await fs.rm(dir,{recursive:true,force:true})}
});

test("saved default tags participate locally without warnings or interpreting natural-language requests",async()=>{
 const p=emptyProject(),a=text("cat_ears"),g={...createGraphNode("combine",0,0),promptOptions:{llm:false,skill:"tags" as const},
 instruction:"进行自由创作，借鉴这些角色元素进行全新的具有设计感的OC制作, moonlight, 微笑, generate a new original character",taskNote:"blue sky, 未知描述"};
 p.promptGraph={nodes:[a,g],edges:[{from:a.id,to:g.id,slot:"free"}]};
 const translate=async(text:string)=>text==="微笑"?"smile":undefined;
 const r=await composeLocalGraphTags(p,g.id,async()=>{throw Error("unexpected image");},undefined,translate);
 expect(r.text).toBe("cat_ears, moonlight, smile, blue_sky");
 expect(r.warnings??[]).toEqual([]);expect(g.promptOptions.llm).toBe(false);
 expect(g.instruction).toContain("OC制作");expect(g.taskNote).toContain("未知描述");
 const originalSignature=graphTask(p,g.id)!.signature;
 p.promptGraph={...p.promptGraph,nodes:[a,{...g,instructionEnabled:false}]};
 const paused=await composeLocalGraphTags(p,g.id,async()=>{throw Error("unexpected");},undefined,translate);
 expect(paused.text).toBe("cat_ears, blue_sky");expect(paused.warnings??[]).toEqual([]);
 expect(graphTask(p,g.id)!.signature).not.toBe(originalSignature);
 const pausedSignature=graphTask(p,g.id)!.signature;
 p.promptGraph={...p.promptGraph,nodes:[a,{...g,instructionEnabled:false,instruction:"different stored default"}]};
 expect(graphTask(p,g.id)!.signature).toBe(pausedSignature);
 p.promptGraph={...p.promptGraph,nodes:[a,g]};
 expect(await composeLocalGraphTags(p,g.id,async()=>{throw Error("unexpected");},undefined,translate)).toEqual(r);
 expect(graphTask(p,g.id)!.signature).toBe(originalSignature);

 const child={...createGraphNode("transform",0,0),instruction:"rain",taskNote:"sunlight"};
 p.promptGraph={nodes:[a,child,{...g,instructionEnabled:false}],edges:[{from:a.id,to:child.id},{from:child.id,to:g.id,slot:"free"}]};
 const chain=await composeLocalGraphTags(p,g.id,async()=>{throw Error("unexpected");},undefined,translate);
 expect(chain.text).toBe("cat_ears, sunlight, blue_sky");
 const saved=projectSchema.parse(p);const savedGroup=saved.promptGraph.nodes.find(n=>n.id===g.id);
 expect(savedGroup).toMatchObject({instructionEnabled:false,instruction:g.instruction,taskNote:g.taskNote,promptOptions:{llm:false}});
});

test("independent default requirement switch omits stored prompt in LLM payload, but preserves one-time note",async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),"tk-default-requirement-")),prompts:string[]=[];
 const service=new AiService(dir,dir,new AssetRegistry(dir),{get:async()=>"",set:async()=>{}},{
  visionFactory:()=>({stop(){},async call<T>(_op:string,data:unknown){prompts.push(JSON.stringify(data));return {text:"valid fixture response",model:"fixture"} as T;}})
 });
 try{
  await service.saveConfig({...await service.config(),model:"fixture",provider:"fixture",transport:"api"});
  const p=emptyProject(),source=text("moonlight"),g={...createGraphNode("combine",0,0),promptOptions:{wd14:false},instruction:"HIDDEN_DEFAULT_123",instructionEnabled:false,taskNote:"CURRENT_NOTE_456"};
  p.promptGraph={nodes:[source,g],edges:[{from:source.id,to:g.id}]};
  expect(await service.runPromptGraphNode(p,g.id)).toMatchObject({text:"valid fixture response"});
  expect(prompts[0]).not.toContain("HIDDEN_DEFAULT_123");expect(prompts[0]).toContain("CURRENT_NOTE_456");
  const restored={...g,instructionEnabled:undefined};p.promptGraph={...p.promptGraph,nodes:[source,restored]};
  expect(await service.runPromptGraphNode(p,g.id)).toMatchObject({text:"valid fixture response"});
  expect(prompts[1]).toContain("HIDDEN_DEFAULT_123");expect(prompts[1]).toContain("CURRENT_NOTE_456");
  expect(g.instruction).toEqual("HIDDEN_DEFAULT_123");
 } finally {await service.stop();await fs.rm(dir,{recursive:true,force:true})}
});

test("per-card portrait re-tag uses configured model/threshold, replaces old features, caches only matching parameters",async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),"tk-live-portrait-")),registry=new AssetRegistry(dir);
 const file=path.join(dir,"portrait.png");await sharp({create:{width:32,height:32,channels:3,background:"#aaeeee"}}).png().toFile(file);
 const model=path.join(dir,"portrait-model.onnx");await fs.writeFile(model,"fixture");await fs.writeFile(path.join(dir,"portrait-model.csv"),"fixture");
 const model2=path.join(dir,"alternate.onnx");await fs.writeFile(model2,"fixture2");await fs.writeFile(path.join(dir,"alternate.csv"),"fixture");
 const requests:unknown[]=[];
 const wd=vi.fn(async(_op:string,args:any)=>{requests.push(args.options);return {tags:["1girl","blue_eyes",...(args.options.threshold<.5?["white_hair","hair_ornament"]:[]),"wrong_(fixture)"],characters:["wrong_(fixture)"],scores:{},provider:"fixture",elapsed:1}});
 const forbidden=vi.fn(async()=>{throw Error("LLM forbidden");});
 const service=new AiService(dir,dir,registry,{get:forbidden,set:forbidden} as any,{wd:{call:wd as any,stop(){}},llm:{call:forbidden as any,stop(){}}},undefined,{preview:async()=>file});
 try{
  const p=emptyProject(),old={...character("named_(fixture)","red_hair","yellow_dress"),source:{kind:"character" as const,character:characterReferenceSchema.parse({id:"named_(fixture)",name:"Named",series:"Fixture",trigger:"named_(fixture)",features:["1girl","red_hair"],outfit:["yellow_dress"],source:"local",thumb:"https://blobs.animadex.net/Outputs/test.webp"})}};
  const group={...createGraphNode("combine",0,0),promptOptions:{llm:false}};
  p.promptGraph={nodes:[old,group],edges:[{from:old.id,to:group.id,purpose:"identity"}]};
  await service.saveConfig({...await service.config(),wdModel:model,threshold:.2,characterThreshold:.8,model:""});
  const catalog=await service.runPromptGraphNode(p,group.id);expect(catalog).toMatchObject({text:expect.stringContaining("red_hair"),tokenInfo:expect.stringContaining("未调用模型")});expect(wd).not.toHaveBeenCalled();
  const forced={...old,source:{...old.source,usePortraitTags:true}};p.promptGraph={...p.promptGraph,nodes:[forced,group]};
  const first=await service.runPromptGraphNode(p,group.id);expect(first).toMatchObject({text:expect.stringContaining("white_hair"),tokenInfo:expect.stringContaining("portrait-model · 阈值 0.2 / 0.8"),wd14:[{cached:false}]});
  if("failure" in first)throw Error(first.failure.message);
  expect(first.text).toContain("named_(fixture)");expect(first.text).not.toContain("wrong_(fixture)");expect(first.text).not.toContain("red_hair");
  expect(await service.runPromptGraphNode(p,group.id)).toMatchObject({wd14:[{cached:true}]});
  await service.saveConfig({...await service.config(),threshold:.95,characterThreshold:.9});
  const changed=await service.runPromptGraphNode(p,group.id);if("failure" in changed)throw Error(changed.failure.message);
  expect(changed.text).not.toContain("white_hair");expect(changed.text).toContain("blue_eyes");expect(changed.tokenInfo).toContain("0.95 / 0.9");expect(changed.wd14?.[0].cached).toBe(false);
  await service.saveConfig({...await service.config(),wdModel:model2});
  expect(await service.runPromptGraphNode(p,group.id)).toMatchObject({tokenInfo:expect.stringContaining("alternate"),wd14:[{cached:false}]});
  expect(wd).toHaveBeenCalledTimes(3);expect(requests).toEqual([expect.objectContaining({model,threshold:.2,character_threshold:.8}),expect.objectContaining({model,threshold:.95,character_threshold:.9}),expect.objectContaining({model:model2,threshold:.95,character_threshold:.9})]);
  expect(forbidden).not.toHaveBeenCalled();
  p.promptGraph={...p.promptGraph,nodes:[old,group]};expect(await service.runPromptGraphNode(p,group.id)).toMatchObject({text:expect.stringContaining("red_hair"),tokenInfo:expect.stringContaining("未调用模型")});
 }finally{await service.stop();await fs.rm(dir,{recursive:true,force:true})}
});


test("GPU local composition batches independent pictures, preserves people, and refilters cached probabilities without inference",async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),"tk-wd-gpu-batch-")),registry=new AssetRegistry(dir);
 const model=path.join(dir,"gpu.onnx");await fs.writeFile(model,"fixture");await fs.writeFile(path.join(dir,"gpu.csv"),"fixture");
 const file1=path.join(dir,"first.png"),file2=path.join(dir,"second.png");
 await sharp({create:{width:32,height:32,channels:3,background:"#aaccff"}}).png().toFile(file1);
 await sharp({create:{width:32,height:32,channels:3,background:"#ffaacc"}}).png().toFile(file2);
 const a=await registry.register(file1),b=await registry.register(file2),forbidden=vi.fn(async()=>{throw Error("LLM forbidden")});
 const wd=vi.fn(async(op:string,args:any)=>{
   expect(op).toBe("wd14-batch");expect(args.requests).toHaveLength(2);
   return args.requests.map((r:any)=>({result:{tags:[],characters:[],scores:{},provider:"CUDAExecutionProvider",elapsed:0.01,
     rawGeneral:r.path===a.path?[["red_coat",.7],["blue_hair",.95]]:[["green_jacket",.96],["black_hair",.7]],rawCharacters:[]}}))
 });
 const service=new AiService(dir,dir,registry,{get:forbidden,set:forbidden} as any,{wd:{call:wd as any,stop(){}},llm:{call:forbidden as any,stop(){}}});
 try{
  const p=emptyProject();p.assets=[a,b];
  const first=character("alice_(fixture)","red_hair","white_dress"),second=character("bob_(fixture)","blue_hair","black_suit");
  const r1={...createGraphNode("reference",0,0),source:{kind:"image" as const,assetId:a.id}},r2={...createGraphNode("reference",0,0),source:{kind:"image" as const,assetId:b.id}};
  const g={...createGraphNode("combine",0,0),promptOptions:{llm:false}};
  p.promptGraph={nodes:[first,second,r1,r2,g],edges:[{from:first.id,to:g.id,purpose:"identity"},{from:second.id,to:g.id,purpose:"identity"},{from:r1.id,to:g.id,slot:"clothes",forPerson:first.id},{from:r2.id,to:g.id,slot:"clothes",forPerson:second.id}]};
  await service.saveConfig({...await service.config(),wdModel:model,wdDevice:"auto",wdConcurrency:2,threshold:.5});
  const low=await service.runPromptGraphNode(p,g.id);if("failure" in low)throw Error(low.failure.message);
  expect(low.text.split("\n")[0]).toContain("red_coat");expect(low.text.split("\n")[0]).not.toContain("green_jacket");expect(low.text.split("\n")[1]).toContain("green_jacket");expect(low.tokenInfo).toContain("GPU CUDA");expect(wd).toHaveBeenCalledTimes(1);
  const args=wd.mock.calls[0][1];expect(args.requests.every((r:any)=>r.options.device==="auto"&&r.options.raw_scores===true)).toBe(true);
  await service.saveConfig({...await service.config(),threshold:.9});
  const high=await service.runPromptGraphNode(p,g.id);if("failure" in high)throw Error(high.failure.message);
  expect(high.text).not.toContain("red_coat");expect(high.text).toContain("green_jacket");expect(high.wd14?.every(r=>r.cached)).toBe(true);expect(wd).toHaveBeenCalledTimes(1);expect(forbidden).not.toHaveBeenCalled();
 }finally{await service.stop();await fs.rm(dir,{recursive:true,force:true})}
});
