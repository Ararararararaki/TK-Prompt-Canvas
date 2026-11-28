const { spawn } = require("node:child_process");
const path = require("node:path");
const root = path.resolve(__dirname, ".."),
  node = process.execPath;
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
function run(file, args, extra = {}) {
  return spawn(node, [path.join(root, "node_modules", file), ...args], {
    cwd: root,
    stdio: "inherit",
    env,
    ...extra,
  });
}
const compile = run("typescript/bin/tsc", ["-p", "tsconfig.electron.json"]);
compile.on("exit", (code) => {
  if (code) {
    process.exitCode = code;
    return;
  }
  const vite = run("vite/bin/vite.js", []),
    controller = new AbortController();
  let app;
  function stop() {
    controller.abort();
    if (app && !app.killed) app.kill();
    if (!vite.killed) vite.kill();
  }
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  (async () => {
    for (let attempt = 0; attempt < 100; attempt++) {
      try {
        if (
          (await fetch("http://127.0.0.1:5178", { signal: controller.signal }))
            .ok
        )
          break;
      } catch {}
      if (controller.signal.aborted) return;
      if (attempt === 99)
        throw Error("Vite did not become ready on 127.0.0.1:5178");
      await new Promise((r) => setTimeout(r, 100));
    }
    app = spawn(require("electron"), [root], {
      cwd: root,
      stdio: "inherit",
      env: { ...env, TK_CANVAS_DEV_URL: "http://127.0.0.1:5178" },
    });
    app.on("exit", stop);
  })().catch((e) => {
    console.error(e);
    stop();
    process.exitCode = 1;
  });
  vite.on("exit", (code) => {
    if (code) process.exitCode = code;
    stop();
  });
});
