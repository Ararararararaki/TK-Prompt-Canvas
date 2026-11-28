import { expect, it } from "vitest";
import { stackSyntax, resolveGroup, type LoraResource } from "../shared/loras";
import { localComfyUrl } from "../electron/http";
it("LoRA 堆保留完整子路径、顺序、独立权重并排除禁用项", () => {
  expect(
    stackSyntax([
      {
        path: "anima/style.safetensors",
        enabled: true,
        weight: 0.7,
        clipWeight: 0.3,
      },
      { path: "off.safetensors", enabled: false, weight: 1, clipWeight: 1 },
    ]),
  ).toBe("<lora:anima/style.safetensors:0.7:0.3>");
  expect(() =>
    stackSyntax([
      { path: "../secret", enabled: true, weight: 1, clipWeight: 1 },
    ]),
  ).toThrow();
});
it("旧分组重名时拒绝模糊选错模型", () => {
  const resources = [
    { name: "same", path: "one/same.safetensors" },
    { name: "same", path: "two/same.safetensors" },
  ] as LoraResource[];
  expect(
    resolveGroup([{ name: "same", weight: 0.8 }], resources).missing,
  ).toHaveLength(1);
  expect(
    resolveGroup([{ name: "two/same", weight: 0.8 }], resources).items[0].path,
  ).toBe("two/same.safetensors");
});
it("ComfyUI 第一版仅允许明确的本机地址", () => {
  expect(localComfyUrl("http://127.0.0.1:8188/")).toBe("http://127.0.0.1:8188");
  for (const url of [
    "https://example.com",
    "http://user:pass@localhost:8188",
    "http://localhost:8188/secret",
  ])
    expect(() => localComfyUrl(url)).toThrow();
});
