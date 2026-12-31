// Hidden packaged app, isolated project; deliberately different pixels, imported tags and cached scores.
const { _electron }=require("playwright"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {writeProject}=require("../desktop/electron/persistence.js"),{emptyProject}=require("../desktop/shared/model.js"),{createGraphNode}=require("../desktop/shared/prompt-graph.js"),{AssetRegistry}=require("../desktop/electron/assets.js");
const root=path.resolve(__dirname,".."),run=fs.mkdtempSync(path.join(root,"test-results","fresh-image-tags-")),data=path.join(run,"data");
const cfg=path.join(data,"ai","settings.json"),model=path.join(run,"pixel-wd14.onnx");
const fixture="CAgSB2ZpeHR1cmU6dgoyCgF4EgF5IgpSZWR1Y2VNZWFuKg0KBGF4ZXNAAUACoAEHKg8KCGtlZXBkaW1zGACgAQISBHRlc3RaIAoBeBIbChkIARIVCgcSBWJhdGNoCgIIBAoCCAQKAggDYhgKAXkSEwoRCAESDQoHEgViYXRjaAoCCANCAhAN"; // [N,4,4,3] -> [N,3] mean BGR
let app,w;
(async()=>{
 fs.mkdirSync(path.dirname(cfg),{recursive:true});fs.writeFileSync(model,Buffer.from(fixture,"base64"));
 fs.writeFileSync(model.replace(".onnx",".csv"),"name,category\nblue_eyes,0\ngreen_eyes,0\nred_eyes,0\n");
 fs.writeFileSync(cfg,JSON.stringify({wdModel:model,wdDevice:"cpu",wdConcurrency:1,threshold:.8,characterThreshold:.9}));
 const file=path.join(run,"pixel.png");await require("sharp")({create:{width:16,height:16,channels:3,background:"#ff0000"}}).png().toFile(file);
 const asset={...await new AssetRegistry(data).register(file),metadata:{tags:["blue_hair","comiket_109"],description:"",category:"gallery",layoutLabel:"reference"}};
 const p=emptyProject(),ref={...createGraphNode("reference",0,0),label:"Photo",source:{kind:"image",assetId:asset.id}},group={...createGraphNode("transform",480,0),role:"free",label:"方案 A",promptOptions:{llm:false,skill:"tags"}};
 p.workspace.editorView="workflow";p.assets=[asset];p.promptGraph={nodes:[ref,group],edges:[{from:ref.id,to:group.id}]};
 writeProject(path.join(data,"recovery.tkcanvas"),p);const exe=process.env.TK_CANVAS_TEST_EXE;
 app=await _electron.launch({executablePath:exe,args:[...(exe?[]:[root]),"--tk-e2e","--disable-background-timer-throttling"],env:{...process.env,TK_CANVAS_DATA:data,TK_CANVAS_BACKGROUND_TEST:"1"},timeout:40000});
 w=await app.firstWindow();w.setDefaultTimeout(15000);await w.waitForFunction(()=>window.__canvasRead?.().ready);
 assert(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().every(w=>!w.isVisible()&&!w.isFocused())));
 const state=()=>w.evaluate(id=>window.__canvasRead().project.promptGraph.nodes.find(n=>n.id===id),group.id);
 const checks=async(text,origin)=>{
  await w.waitForFunction(({id,text,origin})=>{const r=window.__canvasRead().project.promptGraph.nodes.find(n=>n.id===id)?.result;return r?.text===text&&r?.wd14?.[0]?.origin===origin;},{id:group.id,text,origin},{timeout:65000});
  const r=(await state()).result;assert.equal(r.wd14[0].cached,origin==="model-cache");console.log(r.text,r.tokenInfo,r.wd14[0].origin);return r;
 };
 const gen=()=>w.getByRole("button",{name:/^(生成提示词|重新生成)$/}).first().click();
 if(process.env.TK_CHECK_COPY){
   await app.evaluate(({clipboard})=>{clipboard.writeText=t=>{globalThis.copyResult=t;};});
   const copy=async()=>{
     await app.evaluate(()=>{globalThis.copyResult=""});
     await w.getByRole("button",{name:"复制 AI 请求",exact:true}).first().click();
     for(let i=0;i<650;i++){
       const text=await app.evaluate(()=>globalThis.copyResult);
       if(text)return JSON.parse(text.split("\n\nTask input:\n")[1].split("\n\nReference images")[0]);
       await w.waitForTimeout(100);
     }
     throw Error("No clipboard result");
   };
   const first=await copy();
   assert.deepEqual(first.evidence[0].wd14.tags,["red_eyes"]);
   assert.equal(first.evidence[0].imageNumber,1);
   assert.deepEqual(await copy(),first);
   assert.equal((await state()).result,undefined);
   await w.locator(".puzzle-track-head [aria-label=设置]").first().click();
   const toggle=w.getByLabel("复制请求附 WD14",{exact:true}).first();
   await toggle.uncheck();
   assert.equal((await copy()).evidence[0].wd14,undefined);
   await w.waitForTimeout(1700);
   await app.close();
   app=await _electron.launch({executablePath:exe,args:[...(exe?[]:[root]),"--tk-e2e","--disable-background-timer-throttling"],env:{...process.env,TK_CANVAS_DATA:data,TK_CANVAS_BACKGROUND_TEST:"1"},timeout:40000});
   w=await app.firstWindow();await w.waitForFunction(()=>window.__canvasRead?.().ready);
   await app.evaluate(({clipboard})=>{clipboard.writeText=t=>{globalThis.copyResult=t;};});
   assert.equal((await copy()).evidence[0].wd14,undefined);
   const restored=w.getByLabel("复制请求附 WD14",{exact:true}).first();
   if(!await restored.isVisible())await w.locator(".puzzle-track-head [aria-label=设置]").first().click();
   assert.equal(await restored.isChecked(),false);
   await restored.check();
   assert.deepEqual(await copy(),first);
   await gen();await checks("red_eyes","model-cache");
   console.log("PASS copy WD14 on / repeat / off / on / cache",run);
   return;
 }
 await gen();await checks("red_eyes","inference");
 await gen();await checks("red_eyes","model-cache");
 const settings=w.locator(".puzzle-track-head [aria-label=设置]").first();
 if(process.env.TK_CHECK_FILTER){
   const btn=name=>w.getByRole("button",{name,exact:true}).first();
   assert.equal(await w.getByLabel("组合目标").count(),0);
   await btn("WD14 过滤").click();
   const panel=w.locator(".wd-filter:visible").first();
   await panel.getByText("换人",{exact:true}).click();
   assert.equal(await panel.getByLabel("角色五官").isChecked(),false);
   await panel.getByLabel("默认追加词").fill("green_eyes");
   await panel.getByText("完成").click();
   await gen();await checks("green_eyes","model-cache");
   await settings.click();
   assert.equal(await w.getByText("从这些卡片接收内容",{exact:true}).count(),0);
   await w.locator(".graph-instruction textarea").first().fill("sunlight");
   await btn("存为节点预设").click();
   await w.getByLabel("节点预设名称").fill("test-wd");
   await btn("保存节点预设").click();
   await w.getByLabel("空白创作默认预设").waitFor();
   await btn("关闭卡片详情").click();
   const blank=async()=>{
     const count=await w.evaluate(()=>window.__canvasRead().project.promptGraph.nodes.length);
     await btn("空白创作").click();
     await w.waitForFunction(n=>window.__canvasRead().project.promptGraph.nodes.length>n,count);
     return w.evaluate(()=>window.__canvasRead().project.promptGraph.nodes.at(-1));
   };
   for(let i=0;i<2;i++){
     const n=await blank();
     assert.equal(n.instruction,"sunlight");assert.equal(n.promptOptions.llm,false);
     assert.equal(n.wdFilter.append,"green_eyes");assert.equal(n.result,undefined);
     if(!i){await app.close();app=await _electron.launch({executablePath:exe,args:["--tk-e2e","--disable-background-timer-throttling"],env:{...process.env,TK_CANVAS_DATA:data,TK_CANVAS_BACKGROUND_TEST:"1"},timeout:40000});w=await app.firstWindow();await w.waitForFunction(()=>window.__canvasRead?.().ready);await w.locator(".puzzle-track-head").first().waitFor();}
   }
   console.log("PASS filter, save preset, blank, reopen and second blank",run);return;
 }
 await settings.click();
 const reuse=w.getByRole("checkbox",{name:"复用 WD14 分数"}).first();
 assert(await reuse.isChecked());
 await w.getByLabel("闲置后释放模型").first().selectOption("30");
 await reuse.uncheck();
 await w.getByRole("button",{name:"关闭卡片详情",exact:true}).click();
 const tags=path.join(data,"ai","tags"),entry=fs.readdirSync(tags).find(x=>x.endsWith(".json"));assert(entry,"Test probability cache not found");
 const prob=path.join(tags,entry),raw=JSON.parse(fs.readFileSync(prob,"utf8"));
 assert(raw.rawGeneral?.length);raw.rawGeneral=[["blue_eyes",1],["red_eyes",0],["green_eyes",0]];fs.writeFileSync(prob,JSON.stringify(raw));const before=fs.statSync(prob).mtimeMs;
 await gen();await w.waitForFunction(()=>!document.querySelector(".stage-action-bar .graph-primary svg.lucide-x"),null,{timeout:65000});
 const until=Date.now()+65000;while(Date.now()<until&&(fs.statSync(prob).mtimeMs===before||JSON.parse(fs.readFileSync(prob,"utf8")).rawGeneral[0][0]==="blue_eyes"&&JSON.parse(fs.readFileSync(prob,"utf8")).rawGeneral[0][1]===1))await new Promise(r=>setTimeout(r,90));
 const actual=JSON.parse(fs.readFileSync(prob,"utf8"));assert(actual.rawGeneral.find(x=>x[0]==="red_eyes")[1]>.8,"Fresh inference did not replace deliberately poisoned test-only score cache");
 await checks("red_eyes","inference");const after=fs.statSync(prob).mtimeMs;
 assert.equal(JSON.parse(fs.readFileSync(cfg)).wdIdleSeconds,30);
 await settings.click();await reuse.check();await w.getByRole("button",{name:"关闭卡片详情",exact:true}).click();
 await gen();await checks("red_eyes","model-cache");
 let choice=w.getByLabel("组合图片标签来源",{exact:true});if(!(await choice.count())||!(await choice.isVisible().catch(()=>false)))await w.locator(".puzzle-track-head [aria-label=设置]").first().click();
 await choice.selectOption("imported");const close=w.getByRole("button",{name:"关闭卡片详情",exact:true});if(await close.isVisible().catch(()=>false))await close.click();
 await gen();await checks("blue_hair, comiket_109","imported");assert.equal(fs.statSync(prob).mtimeMs,after,"Imported choice triggered model work");
 await require("./test-capture.cjs")(app,w,{path:path.join(run,"imported-choice.png")});console.log("PASS button: fresh original -> poison ignored on regenerate -> deliberate import without inference",run);
})().catch(e=>{console.error(e,run);process.exitCode=1;}).finally(async()=>{if(app)await app.close().catch(()=>{});});
