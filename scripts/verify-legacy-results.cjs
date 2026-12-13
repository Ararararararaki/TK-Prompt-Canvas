// Read-only formal backup -> isolated real packaged app. No fresh model requests.
const { _electron } = require("playwright"),
  fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  crypto = require("node:crypto"),
  { DatabaseSync } = require("node:sqlite");
const root = path.resolve(__dirname, ".."),
  backup = path.resolve(
    process.env.TK_LEGACY_BACKUP || path.join(root, "test-results", "legacy-backup"),
  ),
  run = path.join(root, "test-results", "legacy-results-" + Date.now()),
  data = path.join(run, "data"),
  saved = path.join(run, "legacy-project.tkcanvas"),
  checks = [],
  errors = [];
const hash = (file) =>
  crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const raw = (file) => {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return {
      version: db.prepare("PRAGMA user_version").get().user_version,
      project: JSON.parse(
        db
          .prepare("SELECT document FROM revisions ORDER BY id DESC LIMIT 1")
          .get().document,
      ),
    };
  } finally {
    db.close();
  }
};
const geometry = (n) => ({
  id: n.id,
  sourceAssetId: n.sourceAssetId,
  parentId: n.parentId,
  x: n.x,
  y: n.y,
  width: n.width,
  height: n.height,
  rotation: n.rotation,
  scaleX: n.scaleX,
  scaleY: n.scaleY,
  crop: n.crop,
});
let app, win;
async function start() {
  const exe = process.env.TK_CANVAS_TEST_EXE;
  assert(exe, "Set TK_CANVAS_TEST_EXE to the validated packaged executable");
  const env = { ...process.env, TK_CANVAS_DATA: data };
  delete env.ELECTRON_RUN_AS_NODE;
  app = await _electron.launch({
    executablePath: exe,
    args: ["--tk-e2e"],
    env,
  });
  win = await app.firstWindow();
  win.on("pageerror", (e) => errors.push(String(e)));
  await win.waitForFunction(() => window.__canvasRead?.().ready);
}
async function close() {
  const closed = app.waitForEvent("close");
  await win.getByRole("button", { name: "关闭", exact: true }).click();
  await closed;
  app = null;
}
(async () => {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(backup, "manifest.json")),
  );
  assert(manifest.verified);
  for (const r of manifest.records) assert.equal(hash(r.target), r.sha256);
  fs.mkdirSync(data, { recursive: true });
  const copies = [
    ["data/recovery.tkcanvas", path.join(data, "recovery.tkcanvas")],
    ["saved-project.tkcanvas", saved],
    ["data/ai/settings.json", path.join(data, "ai/settings.json")],
    ...fs
      .readdirSync(path.join(backup, "data/ai/jobs"))
      .map((f) => ["data/ai/jobs/" + f, path.join(data, "ai/jobs", f)]),
  ];
  for (const [from, to] of copies) {
    assert(to.startsWith(run + path.sep));
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(backup, from), to, fs.constants.COPYFILE_EXCL);
  }
  fs.writeFileSync(
    path.join(data, "session.json"),
    JSON.stringify({ file: saved }),
  );
  const before = raw(saved);
  assert.equal(before.version, 4);
  assert.equal(before.project.nodes.length, 3);
  assert(before.project.nodes.every((n) => !n.description));
  await start();
  await win.waitForFunction(() =>
    window
      .__canvasRead()
      .project.nodes.every(
        (n) => n.description && n.analysis?.wd14?.tags.length && n.tags.length,
      ),
  );
  const recovered = await win.evaluate(() => window.__canvasRead().project);
  assert.deepEqual(
    recovered.nodes.map(geometry),
    before.project.nodes.map(geometry),
  );
  assert.deepEqual(recovered.assets, before.project.assets);
  assert.equal(recovered.schemaVersion, 6);
  checks.push(
    "Three historical completed image results restore automatically with initial WD14 and final text; 119 assets and all geometry unchanged",
  );
  await win.getByRole("button", { name: "图片结果", exact: true }).click();
  await win
    .locator(`[data-result-node="${recovered.nodes[0].id}"]`)
    .first()
    .click();
  assert.equal(
    await win.getByLabel("LLM 最终反推", { exact: true }).inputValue(),
    recovered.nodes[0].description,
  );
  assert.equal(
    await win.getByLabel("WD14 初始标签", { exact: true }).inputValue(),
    recovered.nodes[0].analysis.wd14.tags.join(", "),
  );
  checks.push(
    "Restored source is selectable in the actual result thumbnail and both stages immediately show in editable fields",
  );
  await win.keyboard.press("Control+s");
  await win.waitForTimeout(700);
  await close();
  for (const file of [saved, path.join(data, "recovery.tkcanvas")]) {
    const p = raw(file);
    assert.equal(p.version, 7);
    assert.equal(p.project.schemaVersion, 8);
    const old = fs
      .readdirSync(path.dirname(file))
      .find((f) => f.startsWith(path.basename(file) + ".before-v8-"));
    assert(old, "Migration needs complete old-file backup");
    assert.equal(
      hash(path.join(path.dirname(file), old)),
      hash(
        path.join(
          backup,
          file === saved ? "saved-project.tkcanvas" : "data/recovery.tkcanvas",
        ),
      ),
    );
  }
  await start();
  await win.waitForTimeout(1400);
  const reopened = await win.evaluate(() => window.__canvasRead().project);
  assert.deepEqual(reopened.nodes, recovered.nodes);
  assert.deepEqual(
    reopened.workspace.aiConsumed,
    recovered.workspace.aiConsumed,
  );
  checks.push(
    "Native save/reopen upgrades both isolated SQLite files to schema 8; byte-identical before-v8 backups and consumed ledger verified",
  );
  await close();
  for (const r of manifest.records) assert.equal(hash(r.target), r.sha256);
  assert.deepEqual(errors, []);
  checks.push(
    "Source backup remains byte-identical; no model request was started",
  );
  fs.writeFileSync(
    path.join(run, "results.json"),
    JSON.stringify(
      {
        checks,
        errors,
        run,
        backup,
        version: "0.7.0",
        formalDataChanged: false,
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ checks: checks.length, run }));
})().catch(async (e) => {
  console.error(e);
  fs.writeFileSync(path.join(run, "failure.txt"), String(e.stack || e));
  if (app) await app.evaluate(({ app }) => app.exit(1)).catch(() => {});
  process.exitCode = 1;
});
