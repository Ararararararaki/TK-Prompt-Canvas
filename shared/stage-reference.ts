import { readLoraTags, type LoraResource } from "./loras";
import { stageGraph, type StageSettings } from "./stage-generation";
import type { WorkflowGraph } from "./workflows";

export type StageShelf = {
  recent?: StageSettings;
  preferred?: string;
  presets: { name: string; params: StageSettings }[];
};
export type StageAction =
  | { type: "read" }
  | { type: "recent"; params: StageSettings }
  | { type: "prefer"; name?: string }
  | { type: "save"; name: string; params: StageSettings }
  | { type: "delete"; name: string };
export type StageSource =
  { history: string } | { asset: string } | { file: true };

// Walk actual API links backwards. A saved frontend workflow may contain
// disconnected loaders, muted samplers or several different model branches.
export function stageFromGraph(g: WorkflowGraph, resources: LoraResource[]) {
  const values: StageSettings["values"] = {};
  const template = stageGraph(true, true, true);
  function linked(edge: unknown, ...types: string[]) {
    const n =
      Array.isArray(edge) && typeof edge[0] === "string"
        ? g[edge[0]]
        : undefined;
    if (!n || !types.includes(n.class_type))
      throw Error("无法还原 " + types.join(" / ") + " 连接，请使用其他工作流");
    return n;
  }
  function take(id: string, n: WorkflowGraph[string]) {
    for (const [key, def] of Object.entries(template[id].inputs)) {
      if (Array.isArray(def)) continue;
      const v = n.inputs[key];
      if (
        typeof v === "string" ||
        typeof v === "number" ||
        typeof v === "boolean"
      )
        values[id + ":" + key] = v;
      else if (v != null) throw Error("不支持动态参数 " + key);
    }
  }
  const outputs = Object.values(g).filter((n) => n.class_type === "SaveImage");
  if (outputs.length !== 1)
    throw Error("需要单一保存出口的 ComfyUI 文生图记录");
  let edge = outputs[0].inputs.images;
  const output = linked(
    edge,
    "TK Image Select",
    "VAEDecode",
    "UltimateSDUpscale",
  );
  if (output.class_type === "TK Image Select") {
    const sources = Object.entries(output.inputs).filter(
      ([k, v]) => /^image\d+$/.test(k) && Array.isArray(v),
    );
    if (sources.length !== 1) throw Error("多路选图无法确认当前分支");
    edge = sources[0][1];
  }
  const image = linked(edge, "VAEDecode", "UltimateSDUpscale");
  const upscale = image.class_type === "UltimateSDUpscale";
  if (upscale) {
    take("91", image);
    take("86", linked(image.inputs.upscale_model, "UpscaleModelLoader"));
    edge = image.inputs.image;
  }
  const decode = linked(edge, "VAEDecode");
  take("123", linked(decode.inputs.vae, "VAELoader"));
  const last = linked(decode.inputs.samples, "KSampler");
  const prev = linked(last.inputs.latent_image, "KSampler", "EmptyLatentImage");
  const second = prev.class_type === "KSampler",
    first = second ? prev : last;
  if (second) take("106", last);
  take("3", first);
  for (const n of [...(second ? [last] : []), ...(upscale ? [image] : [])])
    for (const key of ["model", "positive", "negative"])
      if (JSON.stringify(n.inputs[key]) !== JSON.stringify(first.inputs[key]))
        throw Error("多阶段使用不同模型或条件，请使用其他工作流");
  const latent = linked(first.inputs.latent_image, "EmptyLatentImage");
  for (const key of ["width", "height"]) {
    const raw = latent.inputs[key];
    const value = Array.isArray(raw)
      ? linked(raw, "AnimaPresetEmptyLatent").inputs[key]
      : raw;
    if (typeof value !== "number" || value <= 0)
      throw Error("无法读取真实画幅");
    values["130:" + key] = value;
  }
  values["121:batch_size"] = Number(latent.inputs.batch_size ?? 1);
  const neg = linked(first.inputs.negative, "CLIPTextEncode");
  if (typeof neg.inputs.text !== "string")
    throw Error("负向词来自动态节点，无法还原");
  values["68:text"] = neg.inputs.text;
  const pos = linked(first.inputs.positive, "CLIPTextEncode");
  let model = linked(
    first.inputs.model,
    "TK Batch LoRA Loader",
    "UNETLoader",
    "SkipLayerGuidanceDiTSimple",
  );
  let clip = pos.inputs.clip,
    triggers = false;
  const loraStack: StageSettings["loraStack"] = [];
  if (model.class_type === "TK Batch LoRA Loader") {
    const loader = model;
    if (linked(clip, "TK Batch LoRA Loader") !== loader)
      throw Error("模型和文本编码器使用了不同的 LoRA");
    const raw = loader.inputs.lora_syntax;
    if (typeof raw !== "string") throw Error("动态 LoRA 串无法还原");
    if (raw.trim()) {
      const active = raw
        .replace(/<lora:[^:<>]+:[+-]?0+(?:\.0+)?(?::[+-]?0+(?:\.0+)?)?>/gi, "")
        .trim();
      if (active) {
        const { items, problems } = readLoraTags(active, resources);
        if (problems.length || items.length > 64)
          throw Error(
            "无法完整还原 LoRA：" + (problems.join("、") || "超过 64 项"),
          );
        loraStack.push(...items);
      }
    }
    const visited = new Set<string>();
    function usesWords(v: unknown): boolean {
      if (!Array.isArray(v) || typeof v[0] !== "string") return false;
      const n = g[v[0]];
      if (n === loader) return v[1] === 2;
      if (!n || visited.has(v[0])) return false;
      visited.add(v[0]);
      return Object.values(n.inputs).some(usesWords);
    }
    triggers =
      loader.inputs.output_trigger_words === true && usesWords(pos.inputs.text);
    clip = loader.inputs.clip;
    model = linked(
      loader.inputs.model,
      "UNETLoader",
      "SkipLayerGuidanceDiTSimple",
    );
  }
  const skip = model.class_type === "SkipLayerGuidanceDiTSimple";
  if (skip) {
    take("157", model);
    model = linked(model.inputs.model, "UNETLoader");
  }
  take("1", model);
  take("120", linked(clip, "MOSSImageCLIPLoader"));
  if (!String(values["1:unet_name"]).toLowerCase().includes("moss"))
    throw Error("请选择 MOSS 出图");
  return {
    values,
    second,
    upscale,
    skip,
    random: true,
    group: "",
    triggers,
    nativeTriggers: triggers,
    lorasEnabled: loraStack.length > 0,
    loraStack,
  } satisfies StageSettings;
}
