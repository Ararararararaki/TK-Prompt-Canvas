import type { AiItem, AiJob } from "./ai";
import type { Project } from "./model";
import { regionSchema, uid } from "./model";
import type { Command } from "./scene/commands";
import { promptTarget, regionVisible } from "./scene/regions";
import { mergeWd14, retainWd14Names } from "./wd14-result";

/** Per-target checks allow progressive results while unrelated scene edits continue. */
export function resultApplicable(p: Project, job: AiJob, item: AiItem) {
  if (p.id !== job.projectId) return false;
  const n = promptTarget(p, item.nodeId ?? "");
  if (!n || n.sourceAssetId !== item.assetId || n.locked || n.promptLocked)
    return false;
  if (
    (job.kind !== "create" || item.assetId !== null) &&
    !p.assets.some((a) => a.id === item.assetId && a.hash === item.hash)
  )
    return false;
  if (
    item.targetCrop &&
    item.targetCrop.some((v, i) => Math.abs(v - n.crop[i]) > 1e-8)
  )
    return false;
  const owner = n.ownerNodeId
    ? p.nodes.find((v) => v.id === n.ownerNodeId)
    : undefined;
  if (owner?.locked || owner?.promptLocked) return false;
  let parent = n.parentId;
  while (parent) {
    const a = p.nodes.find((v) => v.id === parent);
    if (a?.locked || a?.promptLocked) return false;
    parent = a?.parentId ?? null;
  }
  if (
    n.regionId &&
    !regionVisible(
      p,
      p.regions.find((r) => r.id === n.id)!,
      true,
    )
  )
    return false;
  // Initial tags never overwrite prose. Preserve edits made while an LLM was running.
  return (
    item.stage === "wd14" ||
    job.kind === "wd14" ||
    n.description === item.previous ||
    (!!item.regionProposal &&
      job.items.some((v) => v.nodeId === n.id && v.id === n.analysis?.resultId))
  );
}

export function resultCommands(
  p: Project,
  job: AiJob,
  items: AiItem[],
): Command[] {
  const commands: Command[] = [];
  const updates: Extract<Command, { kind: "update" }>["updates"] = [],
    regionUpdates: Extract<Command, { kind: "region-update" }>["updates"] = [],
    regions: Project["regions"] = [];
  for (const item of items) {
    const n = promptTarget(p, item.nodeId ?? "");
    if (!n) continue;
    const initial = item.stage === "wd14" || job.kind === "wd14";
    const wd14 =
      item.wd14 ??
      (job.requests?.find((r) => r.assetId === item.assetId)?.wd14Tags.length
        ? {
            tags: job.requests.find((r) => r.assetId === item.assetId)!
              .wd14Tags,
            characters: [],
            model: "",
            crop: n.crop,
          }
        : n.analysis?.wd14);
    const analysis = {
      ...n.analysis,
      ...(wd14 ? { wd14 } : {}),
      ...(!initial
        ? { resultId: item.id, provider: item.provider, model: job.model }
        : {}),
    };
    if (item.regionProposal) {
      if (!p.regions.some((r) => r.id === item.regionProposal!.id))
        regions.push(
          regionSchema.parse({
            ...item.regionProposal,
            analysis: {
              resultId: item.id,
              provider: item.provider,
              model: job.model,
            },
          }),
        );
      continue;
    }
    const finalTags =
      !item.stage &&
      !item.replacement &&
      wd14 &&
      n.crop.every((v, i) => v === [0, 0, 1, 1][i])
        ? mergeWd14(wd14, n.tags, item.tags, item.rejectedTags)
        : (item.tags ?? []);
    const patch = initial
      ? { analysis, ...(job.kind === "wd14" ? { tags: item.tags ?? [] } : {}) }
      : {
          analysis,
          description:
            job.kind === "create"
              ? item.description
              : retainWd14Names(
                  item.description,
                  wd14?.characters ?? [],
                  finalTags,
                ),
          tags: finalTags,
          ...(item.text !== undefined ? { text: item.text } : {}),
          ...(item.label ? { layoutLabel: item.label } : {}),
        };
    if (item.replacement)
      commands.push({
        kind: "entity",
        ids: [n.id],
        entity: {
          id: uid(),
          name: item.replacement.name,
          description: "",
          color: "#8dbbae",
          character: item.replacement,
        },
      });
    if (n.regionId) {
      const { layoutLabel, ...rest } = patch as typeof patch & {
        layoutLabel?: "object" | "character" | "text";
      };
      regionUpdates.push({
        id: n.id,
        patch: { ...rest, ...(layoutLabel ? { label: layoutLabel } : {}) },
      });
    } else updates.push({ id: n.id, patch });
  }
  // Collapse duplicate phase patches before entering the bounded scene transaction.
  const merged = new Map<string, (typeof updates)[number]["patch"]>();
  for (const u of updates)
    merged.set(u.id, { ...merged.get(u.id), ...u.patch });
  const mergedRegions = new Map<
    string,
    (typeof regionUpdates)[number]["patch"]
  >();
  for (const u of regionUpdates)
    mergedRegions.set(u.id, { ...mergedRegions.get(u.id), ...u.patch });
  const nodes = [...merged].map(([id, patch]) => ({ id, patch })),
    local = [...mergedRegions].map(([id, patch]) => ({ id, patch }));
  for (let i = 0; i < nodes.length; i += 200)
    commands.push({ kind: "update", updates: nodes.slice(i, i + 200) });
  for (let i = 0; i < local.length; i += 200)
    commands.push({ kind: "region-update", updates: local.slice(i, i + 200) });
  for (let i = 0; i < regions.length; i += 200)
    commands.push({ kind: "region-add", regions: regions.slice(i, i + 200) });
  return commands;
}

/** Newest result per target wins. Consumed IDs live in workspace so undo and restart do not reapply a result. */
export function pendingResults(p: Project, jobs: AiJob[]) {
  const consumed = new Set(p.workspace.aiConsumed),
    seen = new Set<string>();
  const entries: { job: AiJob; items: AiItem[] }[] = [];
  const ids: string[] = [];
  for (const job of jobs
    .filter((j) => j.projectId === p.id)
    .sort((a, b) => b.created.localeCompare(a.created))) {
    const items: AiItem[] = [];
    for (const item of [...(job.initial ?? []), ...job.items]) {
      const key = `${item.regionProposal?.id ?? item.nodeId}:${item.stage === "wd14" || job.kind === "wd14" ? "wd14" : "final"}`;
      const older = seen.has(key);
      seen.add(key);
      if (consumed.has(item.id)) continue;
      ids.push(item.id);
      if (!older && resultApplicable(p, job, item)) items.push(item);
    }
    if (items.length) entries.push({ job, items });
  }
  return {
    entries: entries.reverse(),
    consumed: [...p.workspace.aiConsumed, ...ids].slice(-50000),
  };
}
