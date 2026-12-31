// Real app entry point with isolated project, intercepted clipboard and no remote requests.
const { _electron }=require("playwright"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),http=require("node:http");
const {writeProject}=require("../desktop/electron/persistence.js"),{emptyProject,characterReferenceSchema}=require("../desktop/shared/model.js"),{createGraphNode}=require("../desktop/shared/prompt-graph.js");
const root=path.resolve(__dirname,".."),run=fs.mkdtempSync(path.join(root,"test-results","copy-ai-request-")),data=path.join(run,"data");
let app,win;const calls=[];const server=http.createServer((req,res)=>{calls.push([req.method,req.url]);res.setHeader("Content-Type","application/json");res.end(JSON.stringify({data:[]}));});
(async()=>{
  await new Promise(ok=>server.listen(0,"127.0.0.1",ok));fs.mkdirSync(path.join(data,"ai"),{recursive:true});fs.writeFileSync(path.join(data,"ai","settings.json"),JSON.stringify({source:"manual",transport:"api",url:"http://127.0.0.1:"+server.address().port+"/v1",model:"not-a-real-model",wdModel:""}));
  const p=emptyProject(),g={...createGraphNode("combine",420,0),label:"自由组合",blankBoardId:crypto.randomUUID(),instruction:"Maintain a coherent palette.",taskNote:"制作横屏超宽图，八个角色都要保持各自特点。",promptOptions:{llm:false,skill:{id:"fixture",name:"MOSS 测试",format:"layout",rules:"Use clear silhouettes; give each character a separate box."},layoutSize:{width:2048,height:768}}};
  p.workspace.editorView="workflow";p.promptGraph={nodes:[g],edges:[]};
  for(let i=1;i<=8;i++){
    const character=characterReferenceSchema.parse({id:"fixture_character_"+i,name:"角色 "+i,series:"Original OCs",trigger:"fixture_character_"+i,features:["green_eyes","long_hair"],outfit:["coat_"+i],source:"local"});
    const ch={...createGraphNode("reference",0,i*60),label:"角色 "+i,source:{kind:"character",character}},cl={...createGraphNode("reference",180,i*60),label:"服装 "+i,source:{kind:"text",text:"coat_"+i+", brass_buttons"}};
    p.promptGraph.nodes.push(ch,cl);p.promptGraph.edges.push({from:ch.id,to:g.id,slot:"character",purpose:"identity"},{from:cl.id,to:g.id,slot:"clothes",purpose:"context",forPerson:ch.id});
  }
  writeProject(path.join(data,"recovery.tkcanvas"),p);const exe=process.env.TK_CANVAS_TEST_EXE;app=await _electron.launch({executablePath:exe,args:[...(exe?[]:[root]),"--tk-e2e","--disable-background-timer-throttling"],env:{...process.env,TK_CANVAS_DATA:data,TK_CANVAS_BACKGROUND_TEST:"1"},timeout:40000});win=await app.firstWindow();win.setDefaultTimeout(25000);
  await win.waitForFunction(()=>window.__canvasRead?.().ready,null,{timeout:60000});
  await app.evaluate(({BrowserWindow,clipboard})=>{const w=BrowserWindow.getAllWindows()[0];if(w.isVisible()||w.isFocused())throw Error("Expected hidden isolated app");w.setContentSize(1360,1050);globalThis.__copyAIText="";clipboard.writeText=async text=>{globalThis.__copyAIText=text;};});
  const button=win.getByRole("button",{name:"复制 AI 请求",exact:true});await button.waitFor();
  const group=()=>win.evaluate(id=>window.__canvasRead().project.promptGraph.nodes.find(n=>n.id===id),g.id);
  const before=await group();assert.equal(before.result,undefined);assert.equal(before.promptOptions.llm,false);
  await button.click();let text="";for(let i=0;i<120&&!text;i++){text=await app.evaluate(()=>globalThis.__copyAIText);if(!text)await new Promise(r=>setTimeout(r,100));}
  assert(text.includes("Return one complete MOSS absolute-pixel Layout draft JSON for exactly 2048 x 768."));assert(text.includes(g.taskNote));assert(text.includes(g.instruction));assert(text.includes(g.promptOptions.skill.rules));const payload=JSON.parse(text.split("\n\nTask input:\n")[1]);assert.deepEqual(payload.layoutCanvas,{width:2048,height:768});
  assert.equal(payload.evidence.filter(v=>v.slot==="character").length,8);assert.equal(payload.evidence.filter(v=>v.slot==="clothes").length,8);for(let i=1;i<=8;i++){assert(text.includes("fixture_character_"+i));assert(text.includes("coat_"+i));}
  assert.deepEqual(await group(),before);assert.equal(calls.filter(x=>x[0]==="POST").length,0);assert(!fs.existsSync(path.join(data,"ai","tags")));
  await require("./test-capture.cjs")(app,win,{path:path.join(run,"copy-request.png")});
  // The exact button is still available even before any generated result or connected model.
  assert(await button.isEnabled());assert(await win.getByRole("button",{name:"复制",exact:true}).first().isDisabled());
  console.log("PASS application Copy AI request button: 8 distinct characters + 8 outfits, note, skill, 2048x768, zero inference, intact existing output:",run);
})().catch(e=>{console.error(e,run);process.exitCode=1;}).finally(async()=>{if(app)await app.close().catch(()=>{});server.close();});
