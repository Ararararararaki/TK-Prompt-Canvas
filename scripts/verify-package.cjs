// Read-only packaged content comparison; report stays inside the selected release build.
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto"),
  assert = require("node:assert/strict"),
  asar = require("@electron/asar");
const root = path.resolve(__dirname, ".."),
  build = path.resolve(process.argv[2] || "");
assert(
  build.startsWith(path.join(root, "release") + path.sep),
  "Select an existing release build",
);
const resources = path.join(build, "win-unpacked/resources"),
  archive = path.join(resources, "app.asar");
const hash = (b) => crypto.createHash("sha256").update(b).digest("hex");
function files(dir) {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((x) =>
      x.isDirectory()
        ? files(path.join(dir, x.name))
        : [path.join(dir, x.name)],
    );
}
let resourceCount = 0,
  codeCount = 0;
for (const file of files(path.join(root, "objects"))) {
  assert.equal(
    hash(fs.readFileSync(file)),
    hash(fs.readFileSync(path.join(resources, path.relative(root, file)))),
    file,
  );
  resourceCount++;
}
for (const dir of ["desktop", "dist"])
  for (const file of files(path.join(root, dir))) {
    const rel = path.relative(root, file);
    assert.equal(
      hash(fs.readFileSync(file)),
      hash(asar.extractFile(archive, rel)),
      rel,
    );
    codeCount++;
  }
const pkg = JSON.parse(asar.extractFile(archive, "package.json").toString());
assert.equal(pkg.version, require("../package.json").version);
const report = {
  version: pkg.version,
  resources: resourceCount,
  codeFiles: codeCount,
  sha256Exe: hash(
    fs.readFileSync(path.join(build, "win-unpacked/TK Prompt Canvas.exe")),
  ),
  allMatch: true,
};
fs.writeFileSync(
  path.join(build, "artifact-integrity.json"),
  JSON.stringify(report, null, 2),
);
console.log(report);
