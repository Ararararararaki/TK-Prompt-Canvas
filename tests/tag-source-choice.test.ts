import {test,expect,vi} from "vitest";
import fs from "node:fs/promises";import os from "node:os";import path from "node:path";import sharp from "sharp";
import {AiService} from "../electron/ai";import {AssetRegistry} from "../electron/assets";import {emptyProject} from "../shared/model";
import {createGraphNode} from "../shared/prompt-graph";
test("WD14 regeneration never uses gallery metadata, persisted or probability cache; imported selection never invokes model, even on regeneration",async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),"tk-fresh-source-")),registry=new AssetRegistry(dir),forbidden=vi.fn(()=>{throw Error("LLM should not run");});
 let called=0;const read=vi.fn(async()=>({tags:[++called===1?"red_eyes":called===2?"yellow_eyes":"green_eyes"],characters:[],scores:{},provider:"CPUExecutionProvider",elapsed:1}));
 const service=new AiService(dir,dir,registry,{get:forbidden,set:forbidden} as any,{wd:{call:read as any,stop(){}},llm:{call:forbidden as any,stop(){}}});
 try{
 const file=path.join(dir,"sample.png");await sharp({create:{width:12,height:12,channels:3,background:"#996677"}}).png().toFile(file);
 const stored=await registry.register(file),asset={...stored,metadata:{tags:["blue_hair","comiket_109"],category:"gallery",description:"",layoutLabel:"reference" as const}};
 const m=path.join(dir,"x.onnx");await fs.writeFile(m,"fixture");await fs.writeFile(path.join(dir,"x.csv"),"fixture");
 await service.saveConfig({...await service.config(),wdModel:m,wdDevice:"cpu",wdConcurrency:1});const p=emptyProject();p.assets=[asset];
 const ref={...createGraphNode("reference",0,0),source:{kind:"image" as const,assetId:asset.id}},g={...createGraphNode("transform",0,0),role:"free" as const,promptOptions:{llm:false}};
 p.promptGraph={nodes:[ref,g],edges:[{from:ref.id,to:g.id}]};
 expect(await service.runPromptGraphNode(p,g.id,true)).toMatchObject({text:"red_eyes",wd14:[{origin:"inference",cached:false,tags:["red_eyes"]}]});
 expect(await service.runPromptGraphNode(p,g.id,true)).toMatchObject({text:"yellow_eyes",wd14:[{origin:"inference",cached:false,tags:["yellow_eyes"]}]});
 expect(read).toHaveBeenCalledTimes(2);
 p.promptGraph.nodes=[ref,{...g,imageTagSource:"imported"}];
 expect(await service.runPromptGraphNode(p,g.id,true)).toMatchObject({text:"blue_hair, comiket_109",wd14:[{origin:"imported"}]});expect(read).toHaveBeenCalledTimes(2);
 p.promptGraph.edges=[{from:ref.id,to:g.id,imageTagSource:"wd14"}];
 const groupWins=await service.runPromptGraphNode(p,g.id,true);
 expect(groupWins).toMatchObject({text:"blue_hair, comiket_109"});expect(read).toHaveBeenCalledTimes(2);
 p.promptGraph.nodes=[ref,g];
 const preview=await service.previewGraphCard(p,g.id,ref.id,true);expect(preview.tags.map(t=>t.tag)).toEqual(["green_eyes"]);expect(read).toHaveBeenCalledTimes(3);
 const ref2={...ref,id:"other"};p.promptGraph.nodes=[ref,ref2,g];p.promptGraph.edges.push({from:ref2.id,to:g.id,imageTagSource:"imported"});
 const both=await service.runPromptGraphNode(p,g.id,true);if("failure" in both)throw Error("unexpected");expect(both.text).toContain("blue_hair");expect(both.text).toContain("green_eyes");expect(new Set(both.wd14?.map(x=>x.origin))).toEqual(new Set(["inference","imported"]));expect(read).toHaveBeenCalledTimes(4);
 expect(forbidden).not.toHaveBeenCalled();
 }finally{await service.stop();await fs.rm(dir,{recursive:true,force:true})}
});