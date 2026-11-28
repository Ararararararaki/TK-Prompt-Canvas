const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, ".."),
  release = path.join(root, "release");
const output = fs.existsSync(path.join(release, "win-unpacked"))
  ? path.join(
      release,
      "build-" + new Date().toISOString().replace(/[:.]/g, "-"),
    )
  : release;
if (
  !output.startsWith(root + path.sep) ||
  fs.existsSync(path.join(output, "win-unpacked"))
)
  throw Error("Refusing to replace an existing app directory");
console.log(
  "Packaging preview: new app directory " + path.join(output, "win-unpacked"),
);
console.log(
  "Source images, projects, data and existing app directories are preserved.",
);
const assets = spawnSync(
  process.execPath,
  [path.join(root, "scripts/prepare-release.cjs")],
  { cwd: root, stdio: "inherit" },
);
if (assets.status !== 0) {
  process.exitCode = assets.status || 1;
  return;
}
const launcher = spawnSync(
  process.execPath,
  [path.join(root, "scripts/build-launcher.cjs")],
  { cwd: root, stdio: "inherit" },
);
if (launcher.status !== 0) {
  process.exitCode = launcher.status || 1;
  return;
}
const builder = spawnSync(
  process.execPath,
  [
    path.join(root, "node_modules/electron-builder/cli.js"),
    "--dir",
    "--win",
    "--x64",
    "--config.directories.output=" + output,
  ],
  { cwd: root, stdio: "inherit", env: process.env },
);
if (builder.status !== 0) {
  process.exitCode = builder.status || 1;
  return;
}
const executable = path.join(output, "win-unpacked", "TK Prompt Canvas.exe");
if (!fs.existsSync(executable))
  throw Error("Packager did not create the executable");
const manifest = JSON.stringify(
  {
    version: require("../package.json").version,
    executable,
    created: new Date().toISOString(),
  },
  null,
  2,
);
fs.writeFileSync(path.join(output, "candidate.json"), manifest);
if (!process.argv.includes("--stage")) {
  const latest = path.join(release, "latest.json");
  if (fs.existsSync(latest)) {
    const before = fs.readFileSync(latest),
      backup = path.join(output, "previous-latest.json");
    console.log("Release pointer preview: " + before.toString("utf8"));
    fs.writeFileSync(backup, before, { flag: "wx" });
    if (!fs.readFileSync(backup).equals(before))
      throw Error("Release pointer backup mismatch");
  }
  fs.writeFileSync(latest, manifest);
}
console.log("Windows app: " + executable);
