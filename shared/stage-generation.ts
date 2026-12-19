import type { WorkflowGraph } from "./workflows";
import { emptyGeneration, type Project } from "./model";

// Active path of AAA极简moss 文生图  二采放大.json. Reroute 41 is flattened;
// 113/114/122 were bypassed. The editor replaces the string router and prompt cards.
export const stageWorkflowId =
  "d672540f9163a336987f6a169a5ee8afc1d8a3a7d090a05d9eb36e444310de19";
// ComfyUI's web client expands date tokens. Direct API jobs must do this locally.
function stageOutputPrefix(prefix: string, now = new Date()) {
  const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map(n => String(n).padStart(2, "0")).join("-");
  return prefix.replaceAll("%date:yyyy-MM-dd%", day);
}

export function stageGraph(second = true, upscale = true, skip = false): WorkflowGraph {
  const g: WorkflowGraph = {};
  const add = (
    id: string,
    class_type: string,
    inputs: Record<string, unknown>,
  ) => {
    g[id] = { class_type, inputs };
  };
  add("1", "UNETLoader", {
    unet_name: "moss_image_sft_int8_convrot.safetensors",
    weight_dtype: "default",
  });
  add("120", "MOSSImageCLIPLoader", {
    clip_name: "qwen3.5_9b_int8_convrot.safetensors",
    device: "default",
  });
  add("123", "VAELoader", { vae_name: "flux2-vae.safetensors" });
  if(skip) add("157","SkipLayerGuidanceDiTSimple",{model:["1",0],double_layers:"0",single_layers:"22",start_percent:0,end_percent:1});
  add("105", "TK Batch LoRA Loader", {
    model: [skip?"157":"1", 0],
    clip: ["120", 0],
    lora_syntax: "",
    output_trigger_words: false,
  });
  add("8", "CLIPTextEncode", { text: "", clip: ["105", 1] });
  add("68", "CLIPTextEncode", { text: "", clip: ["105", 1] });
  add("130", "AnimaPresetEmptyLatent", {
    width: 1024,
    height: 1536,
    batch_size: 1,
  });
  add("121", "EmptyLatentImage", {
    width: ["130", 1],
    height: ["130", 2],
    batch_size: 1,
  });
  const sampler = {
    model: ["105", 0],
    positive: ["8", 0],
    negative: ["68", 0],
    seed: 0,
    steps: 8,
    cfg: 1,
    sampler_name: "euler",
    scheduler: "sgm_uniform",
    denoise: 1,
  };
  add("3", "KSampler", { ...sampler, latent_image: ["121", 0] });
  if (second)
    add("106", "KSampler", {
      ...sampler,
      latent_image: ["3", 0],
      denoise: 0.3,
    });
  add("85", "VAEDecode", {
    samples: [second ? "106" : "3", 0],
    vae: ["123", 0],
  });
  if (upscale) {
    add("86", "UpscaleModelLoader", { model_name: "4x-AnimeSharp.pth" });
    add("91", "UltimateSDUpscale", {
      ...sampler,
      image: ["85", 0],
      vae: ["123", 0],
      upscale_model: ["86", 0],
      upscale_by: 2,
      steps: 4,
      scheduler: "beta",
      denoise: 0.15,
      mode_type: "None",
      tile_width: 1024,
      tile_height: 1024,
      mask_blur: 8,
      tile_padding: 32,
      seam_fix_mode: "None",
      seam_fix_denoise: 1,
      seam_fix_width: 64,
      seam_fix_mask_blur: 8,
      seam_fix_padding: 16,
      force_uniform_tiles: true,
      tiled_decode: false,
      batch_size: 1,
    });
  }
  add("49", "SaveImage", {
    filename_prefix: stageOutputPrefix("%date:yyyy-MM-dd%/moss"),
    images: [upscale ? "91" : "85", 0],
  });
  return g;
}
export type StageSettings = {
  skip?: boolean;
  nativeTriggers?: boolean;
  second: boolean;
  upscale: boolean;
  values: Record<string, string | number | boolean>;
  random: boolean;
  loraStack: Project["generation"]["loraStack"];
  triggers: boolean;
  group: string;
  lorasEnabled?: boolean;
  loraDrafts?: Record<string, Project["generation"]["loraStack"]>;
  lastStack?: Project["generation"]["loraStack"];
};
export const initialStage: StageSettings = {
  second: true,
  upscale: true,
  values: {},
  random: true,
  loraStack: [],
  triggers: false,
  group: "",
};
export function stageRequest(
  p: Project,
  c: StageSettings,
  text: string,
): Project {
  const generation: Project["generation"] = {
    ...emptyGeneration(),
    workflowId: stageWorkflowId,
    loraStack: c.lorasEnabled === false ? [] : c.loraStack,
    includeTriggers: c.lorasEnabled !== false && c.triggers,
    bindings: {
      positive: { nodeId: "8", input: "text" },
      negative: { nodeId: "68", input: "text" },
      loras: { nodeId: "105", input: "lora_syntax" },
      width: { nodeId: "130", input: "width" },
      height: { nodeId: "130", input: "height" },
    },
    parameters: {
      stageSecond: c.second,
      stageUpscale: c.upscale,
      stageText: text,
      stageSkip: !!c.skip,
      stageNativeTriggers: !!c.nativeTriggers && !!c.triggers && c.lorasEnabled !== false,
    },
  };
  const graph = stageGraph(c.second, c.upscale,c.skip);
  for (const [id, n] of Object.entries(graph))
    for (const [input, def] of Object.entries(n.inputs)) {
      if (Array.isArray(def) || input === "lora_syntax" || id === "8") continue;
      const key = id + ":" + input;
      let v = c.values[key] ?? def;
      if (key === "49:filename_prefix" && typeof v === "string")
        v = stageOutputPrefix(v);
      if (input === "seed" && c.random)
        v = crypto.getRandomValues(new Uint32Array(1))[0];
      if (id === "68") {
        generation.negativePrompt = String(v);
        continue;
      }
      if (
        typeof v === "number" ||
        typeof v === "boolean" ||
        typeof v === "string"
      ) {
        generation.bindings[key] = { nodeId: id, input };
        generation.parameters[key] = v;
      }
    }
  return { ...p, generation };
}
