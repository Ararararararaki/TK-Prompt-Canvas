import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { expect,test,vi } from "vitest";
import sharp from "sharp";
import { AiService } from "../electron/ai";
import { AssetRegistry } from "../electron/assets";
import { emptyProject,characterReferenceSchema } from "../shared/model";
import { createGraphNode } from "../shared/prompt-graph";
const decode=(r:{text:string})=>JSON.parse(r.text.split("\n\nTask input:\n")[1].split("\n\nReference images")[0]);
test("copy builds precisely the live text request including user note, skill and size, without reading credentials or calling inference",async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),"tk-copy-request-")),registry=new AssetRegistry(dir),secret=vi.fn(async()=>"private-key"),wd=vi.fn(()=>{throw Error("must not run WD14")});
 let submitted:any;const call=vi.fn(async(op:string,args:any)=>{submitted=args.messages;return {text:"caption",model:"fixture"}});
 const ai=new AiService(dir,dir,registry,{get:secret,set:async()=>{}} as any,{wd:{call:wd as any,stop(){}},llm:{call:call as any,stop(){}}});
 try{
 await ai.saveConfig({...await ai.config(),source:"manual",transport:"api",url:"http://127.0.0.1:1/v1",model:"fixture"});
 secret.mockClear();const p=emptyProject(),hero=characterReferenceSchema.parse({id:"flora_fixture",name:"Flora",series:"fixture",trigger:"flora_fixture",features:["green_eyes"],outfit:["red_coat"],source:"local"});
 const a={...createGraphNode("reference",0,0),source:{kind:"character" as const,character:hero}},outfit={...createGraphNode("reference",0,50),source:{kind:"text" as const,text:"red_coat, brass_buttons"}},g={...createGraphNode("combine",0,0),instruction:"keep a coherent palette",taskNote:"Eight subjects in a panoramic frame",promptOptions:{skill:{id:"local",name:"My MOSS",format:"layout" as const,rules:"Use clear silhouettes."},layoutSize:{width:2048,height:768}}};
 p.promptGraph={nodes:[a,outfit,g],edges:[{from:a.id,to:g.id,slot:"character"},{from:outfit.id,to:g.id,slot:"clothes",forPerson:a.id}]};
 const before=JSON.stringify(p),request=await ai.runPromptGraphNode(p,g.id,false,true);
 expect(call).not.toHaveBeenCalled();expect(wd).not.toHaveBeenCalled();expect(secret).not.toHaveBeenCalled();expect(JSON.stringify(p)).toBe(before);expect(request.images).toBe(0);expect(request.text).toContain("Use clear silhouettes.");expect(request.text).not.toContain("private-key");
 const data=decode(request);expect(data.layoutCanvas).toEqual({width:2048,height:768});expect(data.taskNote).toBe(g.taskNote);expect(data.instruction).toBe(g.instruction);expect(JSON.stringify(data.evidence)).toContain("brass_buttons");
 await ai.runPromptGraphNode(p,g.id);
 expect(call).toHaveBeenCalledTimes(1);expect(request.text.split("\n\nTask input:\n")[0]).toBe(submitted[0].content);expect(data).toEqual(JSON.parse(submitted[1].content[0].text));
 }finally{await ai.stop();await fs.rm(dir,{recursive:true,force:true});}
});
test("copy with LLM disabled uses selected import, preserves manual result, and asks for referenced images when no model is available",async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),"tk-copy-images-")),registry=new AssetRegistry(dir),forbidden=vi.fn(()=>{throw Error("no inference")});
 const ai=new AiService(dir,dir,registry,{get:forbidden,set:forbidden} as any,{wd:{call:forbidden as any,stop(){}},llm:{call:forbidden as any,stop(){}}});
 try{
 const f=path.join(dir,"source.png");await sharp({create:{width:8,height:8,channels:3,background:"red"}}).png().toFile(f);
 const asset={...await registry.register(f),metadata:{tags:["blue_hair"],category:"gallery",description:"",layoutLabel:"reference" as const}};
 const p=emptyProject();p.assets=[asset];
 const a={...createGraphNode("reference",0,0),source:{kind:"image" as const,assetId:asset.id}},b={...createGraphNode("reference",0,0),source:{kind:"image" as const,assetId:asset.id}},g={...createGraphNode("combine",10,0),manual:"a locked old output",taskNote:"A new request",promptOptions:{llm:false,skill:"tags" as const}};
 p.promptGraph={nodes:[a,b,g],edges:[{from:a.id,to:g.id,slot:"free",imageTagSource:"imported"},{from:b.id,to:g.id,slot:"composition",imageTagSource:"wd14"}]};
 const value=await ai.runPromptGraphNode(p,g.id,false,true),data=decode(value);expect(value.images).toBe(1);expect(data.evidence[0]).toMatchObject({text:"blue_hair",source:"imported tags"});expect(data.evidence[1]).toMatchObject({imageNumber:1});expect(value.text).toContain("WD14 was not run");expect(value.text).toContain("Image 1:");expect(value.text).not.toContain("data:image");expect(p.promptGraph.nodes[2]).toMatchObject({manual:g.manual});expect(forbidden).not.toHaveBeenCalled();
 }finally{await ai.stop();await fs.rm(dir,{recursive:true,force:true});}
});
test("copy runs local WD14, applies main filter, keeps user tags separate and honors off",async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),"tk-copy-filter-")),registry=new AssetRegistry(dir),forbidden=vi.fn(()=>{throw Error("LLM should not run");});
 const read=vi.fn(async()=>({tags:["red_eyes","hat"],characters:[],scores:{},provider:"CPUExecutionProvider",elapsed:1}));
 const service=new AiService(dir,dir,registry,{get:async()=>"",set:forbidden} as any,{wd:{call:read as any,stop(){}},llm:{call:forbidden as any,stop(){}}});
 try{
 const file=path.join(dir,"sample.png");await sharp({create:{width:12,height:12,channels:3,background:"#996677"}}).png().toFile(file);
 const stored=await registry.register(file),asset={...stored,metadata:{tags:["blue_hair","comiket_109"],category:"gallery",description:"",layoutLabel:"reference" as const}};
 const m=path.join(dir,"x.onnx");await fs.writeFile(m,"fixture");await fs.writeFile(path.join(dir,"x.csv"),"fixture");
 await service.saveConfig({...await service.config(),wdModel:m,wdDevice:"cpu",wdConcurrency:1});const p=emptyProject();p.assets=[asset];
 const ref={...createGraphNode("reference",0,0),source:{kind:"image" as const,assetId:asset.id}},g={...createGraphNode("transform",0,0),role:"free" as const,wdFilter:{off:[],exclude:"red_eyes",append:"green_eyes"},promptOptions:{llm:false}};
 p.promptGraph={nodes:[ref,g],edges:[{from:ref.id,to:g.id}]};

 const copy=()=>service.runPromptGraphNode(p,g.id,false,true);
 const first=await copy();
 expect(first.wdImages).toBe(1);
 expect(decode(first)).toMatchObject({userAddedTags:"green_eyes",evidence:[{imageNumber:1,wd14:{tags:["hat"]}}]});
 expect(first.text).not.toContain("red_eyes");
 p.promptGraph.nodes[1]={...g,promptOptions:{llm:false,wd14:false}};
 expect(decode(await copy()).evidence[0].wd14).toBeUndefined();
 expect(read).toHaveBeenCalledTimes(1);
 expect(forbidden).not.toHaveBeenCalled();
 }finally{await service.stop();await fs.rm(dir,{recursive:true,force:true});}
});
