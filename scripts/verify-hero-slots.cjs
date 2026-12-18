const { _electron } = require("playwright");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
(async () => {
  const data = fs.mkdtempSync(path.resolve("test-results/hero-slots-"));
  for (const pack of ["safebooru-v1"]) {
    const src =
        process.env.TK_ILLUSTRATIONS ||
        path.resolve("../TK_Prompt_Canvas_Data/library", pack),
      dst = path.join(data, "library", pack);
    fs.mkdirSync(dst, { recursive: true });
    const catalog = JSON.parse(
      fs.readFileSync(path.join(src, "catalog.json"), "utf8"),
    ).slice(0, 2);
    fs.writeFileSync(path.join(dst, "catalog.json"), JSON.stringify(catalog));
    for (const r of catalog) {
      const f = r.id + "." + r.ext;
      assert(/^\d+\.(jpeg|png|webp)$/.test(f));
      fs.copyFileSync(path.join(src, f), path.join(dst, f));
    }
  }
  const file = path.join(data, "ai/settings.json");
  fs.mkdirSync(path.dirname(file));
  const calls = [];
  const server = require("node:http").createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    calls.push(JSON.parse(raw));
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        choices: [
          {
            message: {
              content: ["Clouds", "Forest", "Forest", "", "", "Recovered"][
                calls.length - 1
              ],
            },
            finish_reason: "length",
          },
        ],
        usage: {
          prompt_tokens: 30,
          completion_tokens: 100,
          completion_tokens_details: { reasoning_tokens: 80 },
        },
      }),
    );
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  server.unref();
  fs.writeFileSync(
    file,
    JSON.stringify({
      source: "manual",
      url: "http://127.0.0.1:" + server.address().port + "/v1",
      transport: "api",
      model: "test",
      retryEmptyLength: true,
    }),
  );
  const env = {
    ...process.env,
    TK_CANVAS_BACKGROUND_TEST: "1",
    TK_CANVAS_DATA: data,
  };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await _electron.launch({
    executablePath: env.TK_CANVAS_TEST_EXE,
    args: env.TK_CANVAS_TEST_EXE ? ["--tk-e2e"] : [process.cwd(), "--tk-e2e"],
    env,
  });
  try {
    const w = await app.firstWindow();
    w.setDefaultTimeout(8000);
    await w.waitForFunction(() => window.__canvasRead?.().ready);
    console.log(data);
    const btn = (name) => w.getByRole("button", { name, exact: true });
    await btn("空白创作").press("Enter");
    await w.getByRole("tab", { name: /分类素材/ }).press("Enter");
    await w
      .locator('.illustration-shelf button[aria-label^="用作主图"]')
      .first()
      .press("Enter");
    const hero = w.locator("#puzzle-hero-stage > img");
    await hero.waitFor();
    const ref = w.locator(".stage-ref-open");
    if(process.env.TK_TEST_SPLIT){
      await btn("设置").first().press("Enter");
      await w.getByLabel("WD14 预反推",{exact:true}).uncheck();
      await hero.click({button:"right"});
      await w.getByRole("menu").getByLabel("新图单独提取").check();
      await btn("加入光影").press("Enter");
      await ref.first().waitFor();
      assert.equal(calls.length,0);
      await w.locator(".puzzle-foot-btns .graph-primary").first().press("Enter");
      await w.waitForFunction(()=>document.querySelector('[aria-label="编辑结果"]')?.value==="Forest",null,{timeout:12000}).catch(e=>{console.log("calls",calls.length);throw e});
      assert.equal(calls.length,2);
      assert.equal(JSON.parse(calls[0].messages.at(-1).content[0].text).aspect,"light");
      console.log("PASS separate light extraction and generation");
      return;
    }
    for (const slot of [
      "action",
      "expression",
      "background",
      "clothes",
      "light",
      "composition",
      "free",
      "character",
    ]) {
      const target = w
        .locator(
          slot === "character"
            ? '[data-puzzle-drop="chars"]'
            : '[data-zone-label="' + slot + '"][data-puzzle-drop="lane"]',
        )
        .first();
      await target.scrollIntoViewIfNeeded();
      await w.waitForTimeout(1000);
      await hero.hover();
      await w.mouse.down();
      await w.mouse.move(400, 230);
      await w.waitForTimeout(350);
      for (let i = 0; i < 5; i++) {
        const b = await target.boundingBox();
        await w.mouse.move(b.x + b.width / 2 + i, b.y + b.height / 2);
        await w.waitForTimeout(400);
        if (await target.evaluate((el) => el.classList.contains("is-hot")))
          break;
      }
      await w.mouse.up();
      await ref.first().waitFor();
      await target
        .locator(slot === "character" ? ".puzzle-char-chip" : ".stage-ref-open")
        .first()
        .waitFor();
      console.log("PASS drag", slot);
    }
    assert.equal(await ref.count(), 7);
    assert.equal(await w.locator(".puzzle-char-chip").count(), 1);
    await btn("作参考").press("Enter");
    await btn("加入动作").press("Enter");
    assert.equal(await ref.count(), 7);
    assert.equal(calls.length, 0);
    console.log("PASS all slots, no repeat, no API on drop");
    await btn("设置").first().press("Enter");
    await w.getByLabel("WD14 预反推", { exact: true }).uncheck();
    const gen = w.locator(".puzzle-foot-btns .graph-primary").first();
    await gen.press("Enter");
    await w
      .waitForFunction(
        () =>
          document.querySelector('[aria-label="编辑结果"]')?.value === "Clouds",
        null,
        { timeout: 8000 },
      )
      .catch(async (e) => {
        console.log(
          (await w.locator("body").innerText()).slice(0, 700),
          calls.length,
        );
        throw e;
      });
    assert.equal(calls.length, 1);
    const content = calls[0].messages.at(-1).content;
    assert.equal(content.filter((i) => i.type === "image_url").length, 1);
    const ev = JSON.parse(content[0].text).evidence;
    console.log(
      ev.map((x) => x.slot),
      ev.map((x) => x.imageNumber),
    );
    assert.equal(ev.length, 9);
    assert(ev.every((x) => x.imageNumber === 1));
    assert.equal(new Set(ev.map((x) => x.slot)).size, 9);
    console.log("PASS single request and one image");
    const previous = await hero.getAttribute("src");
    await w
      .locator(".illustration-shelf .material-tile")
      .nth(1)
      .click({ button: "right" });
    await btn("替换当前主图").press("Enter");
    await w.waitForFunction(
      (prev) =>
        document
          .querySelector("#puzzle-hero-stage > img")
          ?.getAttribute("src") !== prev,
      previous,
    );
    assert.equal(await ref.count(), 7);
    assert.equal(
      await ref.first().locator("img").getAttribute("src"),
      previous,
    );
    await w.locator(".save-indicator.saved").waitFor();
    await w.reload();
    await w.waitForFunction(() => window.__canvasRead?.().ready);
    await ref.first().waitFor();
    assert.equal(
      await ref.first().locator("img").getAttribute("src"),
      previous,
    );
    assert.notEqual(await hero.getAttribute("src"), previous);
    console.log("PASS swap and reopen retain original reference");
  } finally {
    await app.close();
    server.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
