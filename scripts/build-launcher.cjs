// Build the small Windows GUI bootstrapper using the installed .NET Framework.
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto"),
  { execFileSync } = require("node:child_process");
const root = path.resolve(__dirname, ".."),
  compiler = path.join(
    process.env.WINDIR || "C:\\Windows",
    "Microsoft.NET",
    "Framework64",
    "v4.0.30319",
    "csc.exe",
  ),
  source = path.join(root, "launcher", "Program.cs"),
  target = path.join(root, "TK Prompt Canvas.exe"),
  digest = (file) =>
    crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
if (!fs.existsSync(compiler))
  throw Error(
    "The Windows .NET Framework C# compiler is required to build the launcher.",
  );
const plan = {
  source,
  compiler,
  target,
  previousSha256: fs.existsSync(target) ? digest(target) : null,
  sourceSha256: digest(source),
};
console.log(JSON.stringify(plan, null, 2));
if (process.argv.includes("--preview")) return;
const stamp = new Date().toISOString().replace(/[:.]/g, "-"),
  work = path.join(root, ".cache", "launcher-" + stamp);
fs.mkdirSync(work, { recursive: true });
const output = path.join(work, "TK Prompt Canvas.exe");
execFileSync(
  compiler,
  [
    "/nologo",
    "/target:winexe",
    "/platform:x64",
    "/optimize+",
    "/reference:System.Runtime.Serialization.dll",
    "/reference:System.Windows.Forms.dll",
    "/win32icon:" + path.join(root, "build", "icon.ico"),
    "/out:" + output,
    source,
  ],
  { cwd: root, windowsHide: true, stdio: "inherit" },
);
if (fs.existsSync(target)) {
  if (digest(target) !== plan.previousSha256)
    throw Error("Launcher changed during build; refusing replacement.");
  const backup = path.join(root, ".snapshots", "launcher-" + stamp);
  fs.mkdirSync(backup, { recursive: true });
  fs.copyFileSync(
    target,
    path.join(backup, "TK Prompt Canvas.exe"),
    fs.constants.COPYFILE_EXCL,
  );
  if (digest(path.join(backup, "TK Prompt Canvas.exe")) !== plan.previousSha256)
    throw Error("Launcher backup mismatch.");
}
fs.copyFileSync(output, target);
if (digest(target) !== digest(output)) throw Error("Launcher copy mismatch.");
console.log("Native launcher built: " + target);
execFileSync(compiler, [
  "/nologo", "/target:winexe", "/platform:x64", "/optimize+",
  "/reference:System.Windows.Forms.dll", "/reference:System.IO.Compression.dll",
  "/reference:System.IO.Compression.FileSystem.dll",
  "/out:" + path.join(root, ".cache", "CanvasUpdate.exe"),
  path.join(root, "launcher", "Update.cs"),
], { cwd: root, windowsHide: true, stdio: "inherit" });
