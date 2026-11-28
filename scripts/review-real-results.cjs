// Human-review acceptance for the specific real-image fixture used in this release.
// These explicit corrections are review decisions, never an automatic model-accuracy claim.
const { _electron } = require("playwright");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const { readProject } = require("../desktop/electron/persistence");
const { compileScene } = require("../desktop/shared/moss/adapter");
const root = path.resolve(__dirname, ".."),
  run = path.resolve(
    process.env.TK_REAL_ACCEPTANCE ||
      "test-results/real-workspace-packaged-1793728858084",
  );
assert(run.startsWith(path.join(root, "test-results") + path.sep));
const data = path.join(run, "data"),
  source = path.join(data, "recovery.tkcanvas"),
  backup = path.join(run, "before-human-review.tkcanvas"),
  saved = path.join(run, "reviewed-complex.tkcanvas");
assert(
  !fs.existsSync(saved),
  "Preserve prior reviewed output; use a fresh isolated copy",
);
console.log(
  JSON.stringify({
    preview: {
      source,
      backup,
      saved,
      changes: ["Selected comic girl's eye-colour wording and left bbox edge"],
    },
  }),
);
if (!fs.existsSync(backup))
  fs.copyFileSync(source, backup, fs.constants.COPYFILE_EXCL);
assert(fs.readFileSync(source).equals(fs.readFileSync(backup)));
const before = readProject(source),
  girl = before.regions.find(
    (r) => r.ownerNodeId === "comic-main" && r.name === "girl",
  );
assert(girl);
const reference = before.entities.find((e) => e.id === girl.entityId).character;
const features = reference.features.map((value) =>
  value.toLowerCase().replace(/\s+/g, "_"),
);
assert(features.includes("blue_eyes") && features.includes("yellow_eyes"));
const corrected = girl.description.replace(
  "pink and yellow heterochromia eyes",
  "blue and yellow heterochromatic eyes",
);
assert.notEqual(
  corrected,
  girl.description,
  "Review wording differs from this recorded model run; review manually again",
);
let app, win;
const errors = [],
  checks = [];
async function start() {
  const env = { ...process.env, TK_CANVAS_DATA: data };
  delete env.ELECTRON_RUN_AS_NODE;
  const exe = process.env.TK_CANVAS_TEST_EXE;
  app = await _electron.launch({
    executablePath: exe,
    args: exe ? ["--tk-e2e"] : [root, "--tk-e2e"],
    env,
  });
  win = await app.firstWindow();
  win.on("pageerror", (e) => errors.push(String(e)));
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setBounds({ width: 1660, height: 1080 }),
  );
  await win.waitForFunction(() => window.__canvasRead?.().ready);
}
async function close() {
  const done = app.waitForEvent("close");
  await win.getByRole("button", { name: "关闭", exact: true }).click();
  await done;
  app = null;
}
async function read() {
  return win.evaluate(() => window.__canvasRead().project);
}
(async () => {
  await start();
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
  }, saved);
  await win.locator(`[data-region-id="${girl.id}"]`).click();
  const caption = win.getByLabel("对象外观描述", { exact: true });
  await caption.fill(corrected);
  await caption.press("Control+Enter");
  for (const [label, value] of [
    ["左 X %", "8"],
    ["宽 %", "64"],
  ]) {
    const field = win.getByLabel(label, { exact: true });
    await field.fill(value);
    await field.press("Enter");
  }
  const after = await read(),
    changed = after.regions.find((r) => r.id === girl.id);
  assert.equal(changed.description, corrected);
  assert.deepEqual(changed.crop, [0.08, girl.crop[1], 0.64, girl.crop[3]]);
  assert.deepEqual(changed.tags, girl.tags);
  assert.deepEqual(
    after.regions.filter((r) => r.id !== girl.id),
    before.regions.filter((r) => r.id !== girl.id),
  );
  checks.push(
    "Real-image review edits only selected girl's wording and bbox; identity, retained tags and 31 other regions remain unchanged",
  );
  await win.keyboard.press("Control+s");
  await win.waitForTimeout(450);
  await close();
  await start();
  const reopened = await read();
  assert.deepEqual(reopened.regions, after.regions);
  checks.push(
    "Reviewed prompt, source-relative bbox and identity survive actual native save and restart",
  );
  await win.locator(`[data-region-id="${girl.id}"]`).click();
  await win.getByRole("button", { name: "完整提示词", exact: true }).click();
  await win.getByRole("button", { name: "复制完整 MOSS", exact: true }).click();
  const prompt = await app.evaluate(({ clipboard }) => clipboard.readText());
  assert.equal(prompt, compileScene(reopened, { clip: true }).prompt);
  assert.equal(JSON.parse(prompt).items.length, 32);
  fs.writeFileSync(path.join(run, "reviewed-complete-moss.txt"), prompt);
  await win.screenshot({
    path: path.join(run, "actual-reviewed-workspace.png"),
  });
  checks.push(
    "Reviewed 32-region project compiles and copies the canonical full MOSS prompt",
  );
  await close();
  assert.deepEqual(errors, []);
  fs.writeFileSync(
    path.join(run, "human-review.json"),
    JSON.stringify(
      {
        checks,
        errors,
        before: girl,
        after: changed,
        reference,
        saved,
        remaining:
          "Other noted automatic bbox and caption errors still require review; this is not a precision-detector pass.",
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ checks: checks.length, run, saved }));
})().catch(async (e) => {
  console.error(e);
  fs.writeFileSync(
    path.join(run, "human-review-failure.txt"),
    String(e.stack || e),
  );
  if (win)
    await win
      .screenshot({ path: path.join(run, "human-review-failure.png") })
      .catch(() => {});
  if (app) await app.evaluate(({ app }) => app.exit(1)).catch(() => {});
  process.exitCode = 1;
});
