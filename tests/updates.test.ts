import { test, expect } from "vitest";
import { downloadPackage, selectUpdate } from "../electron/updates";
import { createHash } from "node:crypto";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

const bytes = "release";
const digest = createHash("sha256").update(bytes).digest("hex");
const latest = {
  tag_name: "v0.17.10",
  draft: false,
  prerelease: false,
  assets: [
    {
      name: "TK-Prompt-Canvas-v0.17.10-win-x64.zip",
      id: 123,
      state: "uploaded",
      size: bytes.length,
      digest: "sha256:" + digest,
      url: "https://example.org/untrusted",
    },
  ],
};
test("稳定版按数字比较，仅使用本仓库固定下载地址", () => {
  expect(selectUpdate("0.17.9", latest)?.url).toBe(
    "https://api.github.com/repos/Ararararararaki/TK-Prompt-Canvas/releases/assets/123",
  );
  expect(selectUpdate("0.17.10", latest)).toBeNull();
  expect(selectUpdate("1.0.0", latest)).toBeNull();
  for (const patch of [
    { draft: true },
    { prerelease: true },
    { tag_name: "v0.17.11" },
    { assets: [] },
    { assets: [{ ...latest.assets[0], digest: null }] },
  ])
    expect(() => selectUpdate("0.17.9", { ...latest, ...patch })).toThrow();
});
test("校验拒绝截断、超长以及等长篡改，正常下载字节一致", async () => {
  const dir = await mkdtemp(join(tmpdir(), "canvas-update-test-"));
  try {
    for (const data of ["releas", "release!", "releasX"]) {
      await expect(
        downloadPackage(
          new Response(data),
          join(dir, data),
          bytes.length,
          digest,
          () => {},
        ),
      ).rejects.toThrow();
    }
    const file = join(dir, "ok");
    await downloadPackage(
      new Response(bytes),
      file,
      bytes.length,
      digest,
      () => {},
    );
    expect(await readFile(file, "utf8")).toBe(bytes);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
