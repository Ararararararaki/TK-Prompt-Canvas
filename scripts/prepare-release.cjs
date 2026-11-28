// Reproducible assets and license inventory from the installed locked packages.
const fs = require("node:fs"),
  path = require("node:path"),
  sharp = require("sharp");
const root = path.resolve(__dirname, "..");
(async () => {
  const png = await sharp(path.join(root, "build/icon.svg")).png().toBuffer();
  const ico = Buffer.alloc(22);
  ico.writeUInt16LE(1, 2);
  ico.writeUInt16LE(1, 4);
  ico.writeUInt16LE(1, 10);
  ico.writeUInt16LE(32, 12);
  ico.writeUInt32LE(png.length, 14);
  ico.writeUInt32LE(22, 18);
  fs.writeFileSync(
    path.join(root, "build/icon.ico"),
    Buffer.concat([ico, png]),
  );
  const licenses = path.join(root, "licenses");
  fs.mkdirSync(licenses, { recursive: true });
  const lock = require("../package-lock.json"),
    rows = [];
  for (const [relative, entry] of Object.entries(lock.packages)) {
    if (!relative || entry.dev) continue;
    const dir = path.join(root, relative),
      pkgPath = path.join(dir, "package.json");
    if (!fs.existsSync(pkgPath)) continue;
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")),
      label = pkg.name.replace(/[/@]/g, "_");
    rows.push(
      `| ${pkg.name} | ${pkg.version} | ${pkg.license || "See upstream files"} |`,
    );
    for (const file of fs.readdirSync(dir))
      if (
        /^(licen[cs]e|copying|notice)(\.|$)/i.test(file) &&
        fs.statSync(path.join(dir, file)).isFile()
      )
        fs.copyFileSync(
          path.join(dir, file),
          path.join(licenses, label + "-" + file),
        );
  }
  const native = path.join(root, "node_modules/@img/sharp-win32-x64");
  fs.copyFileSync(
    path.join(native, "README.md"),
    path.join(licenses, "sharp-win32-x64-licensing.md"),
  );
  fs.copyFileSync(
    path.join(native, "versions.json"),
    path.join(licenses, "sharp-native-versions.json"),
  );
  fs.copyFileSync(
    path.join(root, "node_modules/electron/dist/LICENSE"),
    path.join(licenses, "Electron-LICENSE"),
  );
  fs.copyFileSync(
    path.join(root, "node_modules/electron/dist/LICENSES.chromium.html"),
    path.join(licenses, "LICENSES.chromium.html"),
  );
  const pythonRows = [],
    pythonLock = [];
  const site = path.join(root, "runtime", "Lib", "site-packages");
  const copyNotices = (source, prefix, insideLicenses = false) => {
    for (const item of fs.readdirSync(source, { withFileTypes: true })) {
      const file = path.join(source, item.name),
        label = prefix + "-" + item.name;
      if (
        item.isDirectory() &&
        (insideLicenses || /licenses?/i.test(item.name))
      )
        copyNotices(file, label, true);
      else if (
        item.isFile() &&
        (insideLicenses || /licen[cs]e|copying|notice/i.test(item.name))
      )
        fs.copyFileSync(
          file,
          path.join(licenses, label.replace(/[/\\]/g, "_")),
        );
    }
  };
  for (const dir of fs.readdirSync(site)) {
    if (!dir.endsWith(".dist-info")) continue;
    const meta = fs.readFileSync(path.join(site, dir, "METADATA"), "utf8"),
      name = meta.match(/^Name: (.+)$/m)?.[1],
      version = meta.match(/^Version: (.+)$/m)?.[1];
    if (name && version) {
      pythonRows.push(
        `| ${name} | ${version} | Included wheel metadata and license texts |`,
      );
      pythonLock.push(`${name}==${version}`);
    }
    copyNotices(path.join(site, dir), "python-" + dir);
  }
  const recordedLock = fs
    .readFileSync(path.join(root, "backend/runtime-packages-lock.txt"), "utf8")
    .trim()
    .split(/\r?\n/)
    .sort();
  if (JSON.stringify(recordedLock) !== JSON.stringify(pythonLock.sort()))
    throw Error(
      "Independent Python wheel inventory differs from the reviewed runtime lock",
    );
  for (const name of ["onnxruntime", "numpy", "PIL"])
    copyNotices(path.join(site, name), "python-" + name);
  const notice = `# Third-party notices\n\nGenerated from package-lock.json and the installed production packages. TK Prompt Canvas code is MIT. Reviewed MIT WD14 preprocessing and static DSH connection code are adapted from TK Dataset Studio commit 461f9fb4d0f096e9a1538e74d610f7b53ef2b63d, copyright (c) 2026 TK Dataset Studio contributors; tagger preprocessing also credits (c) 2024 pythongosssss. See TK-Dataset-Studio-MIT.txt. No ComfyUI or Toolkit GPL source is copied or bundled; their existing local HTTP services are reused.\n\n| Package | Installed version | Declared license |\n| --- | --- | --- |\n${rows.sort().join("\n")}\n\nOriginal license texts are in resources/licenses in the packaged app, and licenses in this source project. Electron 45.2.1 ships its own LICENSE and LICENSES.chromium.html.\n\nSharp's Windows native bundle @img/sharp-win32-x64 0.35.5 includes libvips 8.18.7 and other native libraries under Apache-2.0 AND LGPL-3.0-or-later and the other terms documented in sharp-win32-x64-licensing.md. The unmodified native libraries are shipped as replaceable DLLs under resources/app.asar.unpacked/node_modules/@img/sharp-win32-x64/lib. LGPL/GPL v3 text and the exact component version inventory are included. There are no application restrictions on modification or reverse engineering for debugging modifications to these libraries.\n\nUpstream source and build recipes: https://github.com/lovell/sharp/tree/v0.35.5 and https://github.com/lovell/sharp-libvips ; libvips source: https://github.com/libvips/libvips/tree/v8.18.7 . Consult the native bundle's licensing inventory when redistributing.\n\nMOSS compiler: shared/moss/vendor adapts the Apache-2.0 community TypeScript compiler at a67b5af7cfcae93fe54675f570af3aa4cd0c7784, itself a port of OpenMOSS/MOSS-Image compile_prompt.py at 1961ca3d111b828e65278656cde0c8f94484f4dd. The pinned Python file under tests/reference is a differential test oracle. The unmodified official SKILL.md, references/layout.md and scripts/compile_prompt.py are distributed under resources/skills/moss-image-prompt-enhancer with their Apache-2.0 LICENSE and upstream.json revision/SHA-256 manifest. Application processing presets and local reference rules are separate from these official files. Attribution headers and MOSS-layout-editor-Apache-2.0.txt are included. Sources: https://github.com/moss-image-community/moss-image-layout-editor and https://github.com/OpenMOSS/MOSS-Image .\n\nThe independently copied CPython 3.12.10 AMD64 runtime retains the full PSF license in Python-3.12.10-LICENSE.txt. Its site-packages were installed fresh with the explicit proxy; wheel licenses and exact installed versions follow. No old site-packages, models, secrets or user databases are bundled.\n\n| Python package | Installed version | Notices |\n| --- | --- | --- |\n${pythonRows.sort().join("\n")}\n\nAll versions above are installed artifacts, not assumptions about other machines.\n`;
  const objectNotices = fs.readFileSync(
    path.join(root, "objects/ATTRIBUTIONS.md"),
    "utf8",
  );
  fs.writeFileSync(
    path.join(root, "THIRD-PARTY-NOTICES.md"),
    notice + "\n" + objectNotices,
  );
  console.log(
    `Prepared icon and ${rows.length} installed package license entries.`,
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
