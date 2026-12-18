const fs = require("fs"),
  path = require("path"),
  assert = require("assert");
(async () => {
  fs.mkdirSync("test-results", { recursive: true });
  const data = fs.mkdtempSync(path.resolve("test-results/prompt-history-"));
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
  const env = {
    ...process.env,
    TK_CANVAS_BACKGROUND_TEST: "1",
    TK_CANVAS_DATA: data,
  };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await require("playwright")._electron.launch({
    executablePath: env.TK_CANVAS_TEST_EXE,
    args: env.TK_CANVAS_TEST_EXE ? ["--tk-e2e"] : [process.cwd(), "--tk-e2e"],
    env,
  });
  try {
    const w = await app.firstWindow();
    w.setDefaultTimeout(18000);
    w.on("pageerror", (e) => console.log(String(e)));
    await w.waitForFunction(() => window.__canvasRead?.().ready);
    await w
      .getByRole("button", { name: "空白创作", exact: true })
      .press("Enter");
    const tab = w.getByRole("tab", { name: /分类素材/ });
    await tab.press("Enter");
    console.log(await tab.innerText());
    const s = w.locator(".illustration-shelf"),
      count = async () =>
        console.log(
          await s.locator(".stage-catalog-controls span").innerText(),
        );

    const tile = (i) => s.locator(".material-tile").nth(i);
    const hero = async (i) => {
      const src = await tile(i).locator("img").getAttribute("src");
      await w.waitForFunction(
        (x) => {
          let img = document.querySelector("#puzzle-hero-stage img");
          return img?.naturalWidth > 0 && img.src.includes(x);
        },
        src.split("/").pop(),
        { timeout: 6000 },
      );
      console.log("PASS hero", i);
    };

    console.log(data);
    await w.waitForTimeout(900);
    await app.evaluate(({ ipcMain }) => {
      let n = 0;
      ipcMain.removeHandler("tk:prompt-graph-run");
      ipcMain.handle("tk:prompt-graph-run", () => {
        n++;
        return {
          text: (n <= 2 ? "Maple" : "Ocean") + " valley " + n,
          model: "Test model",
        };
      });
    });
    const btn = (name, loc = w) =>
      loc.getByRole("button", { name, exact: true });
    const out = w.getByLabel("编辑结果", { exact: true }).first();
    const step = w.locator(".ph-step").first();
    async function gen(i, num) {
      await tile(i).locator('button[aria-label^="用作主图"]').press("Enter");
      await hero(i);
      for (let j = 1; j <= num; j++) {
        const b = w.locator(".puzzle-foot-btns .graph-primary").first();
        console.log(
          await b.innerText(),
          await b.isEnabled(),
          await b.getAttribute("title"),
        );
        await b.press("Enter");
        await step.getByText(j + "/" + j, { exact: true }).waitFor();
        assert((await step.innerText()).includes(j + "/" + j));
        console.log(await step.innerText(), await out.inputValue());
      }
    }
    await gen(0, 2);
    await gen(1, 3);
    await btn("上一版提示词").press("Enter");
    assert.equal(await out.inputValue(), "Ocean valley 4");
    await btn("下一版提示词").press("Enter");
    await w.keyboard.press("Alt+h");
    const panel = w.locator(".ph-panel");
    await panel.waitFor();
    const pic = panel.locator(".ph-album");
    await panel.getByText("按主图", { exact: false }).first().press("Enter");
    assert.equal(await pic.count(), 2);
    await pic.first().locator("img").waitFor();
    const shot = async (name) => {
      await w.waitForTimeout(300);
      await require("./test-capture.cjs")(app, w, {
        path: path.join(data, name + ".png"),
        clip: {
          x: Math.round((await panel.boundingBox()).x),
          y: 46,
          width: 352,
          height: 710,
        },
      });
    };
    await shot("album");
    assert(
      await pic
        .first()
        .evaluate(
          (e) =>
            e.querySelector("small").getBoundingClientRect().top >=
            e.querySelector("img").getBoundingClientRect().bottom,
        ),
    );
    const search = panel.getByRole("searchbox");
    await search.fill("Maple");
    assert.equal(await pic.count(), 1);
    console.log(await pic.innerText());
    await pic.press("Enter");
    const item = panel.locator("article").first();
    await btn("仅借词", item).press("Enter");
    await hero(1);
    assert.equal(await out.inputValue(), "Maple valley 2");
    await btn("切图并回填", item).press("Enter");
    await hero(0);
    assert.equal(await out.inputValue(), "Maple valley 2");
    console.log("PASS borrow/switch", await step.innerText());
    await btn("对比当前", panel.locator("article").nth(1)).press("Enter");
    await panel.locator("ins").waitFor();
    await btn("星标", item).press("Enter");
    await panel
      .locator('button[aria-label="星标"][aria-pressed="true"]')
      .waitFor();
    await shot("diff");
    console.log("drawer", await panel.boundingBox());
    await btn("组合设置", panel).press("Enter");
    await w.locator(".graph-details").waitFor();
    await btn("提示词历史", w.locator(".graph-details")).press("Enter");
    await panel.waitFor();
    await btn("关闭提示词历史").press("Enter");
    await out.fill("hand edit");
    await out.blur();
    await step.getByText("3/3").waitFor();
    await btn("上一版提示词").press("Enter");
    assert.equal(await out.inputValue(), "Maple valley 2");
    await w.reload();
    await w.waitForFunction(() => window.__canvasRead?.().ready);
    await w.keyboard.press("Alt+h");
    await panel.waitFor();
    await panel.locator("article").first().waitFor();
    const stats = await w.evaluate(async () => {
      const db = await new Promise((ok) => {
        const req = indexedDB.open("tk-prompt-history");
        req.onsuccess = () => ok(req.result);
      });
      return Promise.all(
        [...db.objectStoreNames].map(
          (n) =>
            new Promise((ok) => {
              const req = db.transaction(n).objectStore(n).getAll();
              req.onsuccess = () =>
                ok([
                  n,
                  req.result.length,
                  req.result.map((x) => x.size || x.promptText),
                ]);
            }),
        ),
      );
    });
    console.log(stats);
    assert.equal(stats.find((x) => x[0] === "prompt_history_thumbs")[1], 2);
    console.log("PASS reload");
    assert.equal(stats.find((x) => x[0] === "records")[1], 6);
    await btn("关闭提示词历史").press("Enter");
    const film = w.getByRole("button", { name: /^主图历史/ }).first();
    await film.press("Enter");
    const cell = w.locator(".puzzle-film-cell").filter({ hasText: "微笑 02" });
    assert((await cell.innerText()).includes("3 词"));
    await cell.locator(".puzzle-film-item").click({ button: "right" });
    await panel.waitFor();
    await hero(1);
    assert.equal(await panel.locator("article").count(), 3);
    await btn("关闭提示词历史").press("Enter");
    await film.press("Enter");
    await cell.locator(".puzzle-film-remove").press("Enter");
    await btn("关闭主图历史").press("Enter");
    await w.keyboard.press("Alt+h");
    await search.fill("Ocean");
    await panel.locator("article img").first().waitFor();
    assert(await btn("切图并回填", panel).first().isDisabled());
    w.once("dialog", (d) => d.accept());
    await btn("清空列表").press("Enter");
    await panel.locator("article").first().waitFor({ state: "detached" });
    await w.waitForFunction(async () => {
      const db = await new Promise((ok) => {
        const req = indexedDB.open("tk-prompt-history");
        req.onsuccess = () => ok(req.result);
      });
      return new Promise((ok) => {
        const req = db
          .transaction("prompt_history_thumbs")
          .objectStore("prompt_history_thumbs")
          .count();
        req.onsuccess = () => ok(req.result === 1);
      });
    });
    console.log("PASS deleted image, cached cover, cleanup");
    await btn("关闭提示词历史").press("Enter");
    await btn("空白创作").press("Enter");
    assert.equal(await step.locator("span").count(), 0);
    await out.fill("Blank one");
    await out.blur();
    await step.getByText("1/1").waitFor();
    await btn("空白创作").press("Enter");
    assert.equal(await step.locator("span").count(), 0);
    console.log("PASS blank isolation");
    await out.fill("Blank two");
    await out.blur();
    await step.getByText("1/1").waitFor();
    await w.locator('[data-puzzle-drop="board-new-group"]').press("Enter");
    assert.equal(await step.locator("span").count(), 0);
    await out.fill("Parallel edit");
    await out.blur();
    await step.getByText("1/1").waitFor();
    await btn("历史", step).press("Enter");
    await panel.getByText("Parallel edit", { exact: true }).waitFor();
    assert.equal(await panel.locator("article").count(), 1);
    await btn("本图全部并行组", panel).press("Enter");
    await panel.getByText("Blank two", { exact: true }).waitFor();
    assert.equal(await panel.locator("article").count(), 2);
    console.log("PASS parallel group isolation");
  } finally {
    await app.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
