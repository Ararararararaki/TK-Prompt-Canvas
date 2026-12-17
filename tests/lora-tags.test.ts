import { it, expect } from "vitest";
import {
  readLoraTags,
  copyLoraTags,
  stackSyntax,
  toggleLora,
  type LoraResource,
} from "../shared/loras";
const resources = [
  "moss/画风 (1).safetensors",
  "Moss-V2.safetensors",
  "x/multi.pt",
  "y/multi.pt",
].map((path) => ({ path, name: path.replace(/\.[^.]+$/, "") }) as LoraResource);
it("reads a pasted Toolkit stack and keeps inactive entries, model and clip", () => {
  const result = readLoraTags(
    " <lora:moss\\画风 (1):0.00> <LORA:Moss-V2:0.6:-.2> ",
    resources,
  );
  expect(result.problems).toEqual([]);
  expect(result.items[0].enabled).toBe(false);
  expect(toggleLora(result.items[0], true).weight).toBe(1);
  expect(stackSyntax(result.items)).toBe("<lora:Moss-V2.safetensors:0.6:-0.2>");
  expect(readLoraTags(copyLoraTags(result.items), resources)).toEqual(result);
});
it("rejects ambiguous, missing, repeated or broken tags without losing matches", () => {
  const result = readLoraTags(
    "<lora:multi:1> <lora:none:1> <lora:画风 (1):.35> <lora:画风 (1):.7> <lora:foo:bad> <lora:x",
    resources,
  );
  expect(result.items).toHaveLength(1);
  expect(result.items[0].weight).toBe(0.35);
  expect(result.problems).toHaveLength(5);
});
