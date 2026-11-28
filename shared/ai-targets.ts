import type { Project } from "./model";
import { descendants } from "./scene/geometry";
import { promptTarget, regionVisible, regionIds } from "./scene/regions";

/** Global means placed canvas images, never every unplaced library asset. */
export function aiTargets(
  project: Project,
  selection: string[],
  scope: "selection" | "canvas",
) {
  const ids = new Set(
    scope === "canvas"
      ? project.nodes.map((n) => n.id)
      : descendants(project, selection),
  );
  for (const id of regionIds(project, [...ids])) ids.add(id);
  const nodes = [...ids]
    .map((id) => promptTarget(project, id))
    .filter(
      (n) =>
        n &&
        n.sourceAssetId &&
        (!n.regionId ||
          regionVisible(
            project,
            project.regions.find((r) => r.id === n.id)!,
          )),
    ) as NonNullable<ReturnType<typeof promptTarget>>[];
  return { nodes, sources: new Set(nodes.map((n) => n.sourceAssetId)).size };
}
