import { expect, it } from "vitest";
import { emptyProject } from "../shared/model";
import { stageFromGraph } from "../shared/stage-reference";
import {
  stageGraph,
  stageRequest,
  stageWorkflowId,
} from "../shared/stage-generation";
import { prepareWorkflow } from "../shared/workflows";
import type { LoraResource } from "../shared/loras";
import { stageShelf } from "../electron/stage-presets";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
const resources = [
  {
    path: "folder/turbo.safetensors",
    baseModel: "moss",
    trainedWords: ["unused"],
  },
] as LoraResource[];
function sample() {
  const g = stageGraph(false, false, true);
  g["152"] = structuredClone(g["1"]);
  g["152"].inputs.unet_name = "moss_heal.safetensors";
  g["157"].inputs.model = ["152", 0];
  g["106"] = structuredClone(g["3"]);
  Object.assign(g["3"].inputs, { steps: 12, cfg: 1.5, scheduler: "simple" });
  Object.assign(g["105"].inputs, {
    lora_syntax: "<lora:missing:0.00> <lora:folder/turbo:1.00>",
    output_trigger_words: true,
  });
  g["8"].inputs.text = ["111", 0];
  g["111"] = {
    class_type: "StringConcatenate",
    inputs: {
      string_a: ["105", 2],
      string_b: "previous identity",
      delimiter: ", ",
    },
  };
  g["68"].inputs.text = "blur";
  return g;
}
it("follows the active path, ignores unused nodes and never carries over the previous subject", () => {
  const g = sample();
  const c = stageFromGraph(g, resources);
  expect(c).toMatchObject({
    second: false,
    upscale: false,
    skip: true,
    triggers: true,
    values: {
      "1:unet_name": "moss_heal.safetensors",
      "3:cfg": 1.5,
      "3:scheduler": "simple",
      "68:text": "blur",
    },
  });
  expect(JSON.stringify(c)).not.toContain("previous identity");
  expect(c.loraStack).toEqual([
    {
      path: "folder/turbo.safetensors",
      enabled: true,
      weight: 1,
      clipWeight: 1,
    },
  ]);
  const wf = {
    id: stageWorkflowId,
    graph: g,
    created: "",
    fields: [],
    name: "test",
    defaults: {},
  };
  for (const enabled of [true, false]) {
    const p = stageRequest(
      emptyProject(),
      { ...c, lorasEnabled: enabled },
      "new identity",
    );
    const { graph } = prepareWorkflow(p, wf, resources, {});
    expect(graph["105"].inputs.output_trigger_words).toBe(enabled);
    expect(graph["105"].inputs.lora_syntax).toBe(
      enabled ? "<lora:folder/turbo.safetensors:1:1>" : "",
    );
    expect(graph["158"]?.inputs.string_b).toBe(
      enabled ? "new identity" : undefined,
    );
    expect(graph["8"].inputs.text).toEqual(
      enabled ? ["158", 0] : "new identity",
    );
    expect(graph["105"].inputs.model).toEqual(["157", 0]);
    expect(graph["106"]).toBeUndefined();
  }
});
it("fails closed for missing active adapters and ambiguous outputs", () => {
  const g = sample();
  expect(() => stageFromGraph(g, [])).toThrow(/LoRA/);
  g["50"] = g["49"];
  expect(() => stageFromGraph(g, resources)).toThrow(/出口/);
});
it("round trips named and recent configurations without mixing disabled switches", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "tk-preset-"));
  try {
    const params = stageFromGraph(sample(), resources);
    await stageShelf(dir, { type: "save", name: "A", params });
    await stageShelf(dir, { type: "prefer", name: "A" });
    await stageShelf(dir, {
      type: "recent",
      params: { ...params, lorasEnabled: false },
    });
    const s = await stageShelf(dir, { type: "read" });
    expect(s.preferred).toBe("A");
    expect(s.presets[0].params.lorasEnabled).toBe(true);
    expect(s.recent?.lorasEnabled).toBe(false);
    expect(
      (await stageShelf(dir, { type: "delete", name: "A" })).preferred,
    ).toBeUndefined();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
