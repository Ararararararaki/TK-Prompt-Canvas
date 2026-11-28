import type { Project, SceneNode } from "../../shared/model";
import type { Command } from "../../shared/scene/commands";
/** All prompt editing uses the scene command routing. */
export function promptUpdate(
  p: Project,
  id: string,
  patch: Partial<SceneNode>,
): Command {
  if (!p.regions.some((r) => r.id === id))
    return { kind: "update", updates: [{ id, patch }] };
  const allowed = [
    "name",
    "crop",
    "description",
    "text",
    "tags",
    "analysis",
    "entityId",
    "promptLocked",
    "locked",
    "visible",
    "participates",
  ];
  const fields = Object.fromEntries(
    Object.entries(patch).filter(([k]) => allowed.includes(k)),
  );
  return {
    kind: "region-update",
    updates: [
      {
        id,
        patch: {
          ...fields,
          ...(patch.layoutLabel ? { label: patch.layoutLabel } : {}),
        },
      },
    ],
  };
}
export const parseTags = (text: string) =>
  [
    ...new Set(
      text
        .split(/[,，\n]+/)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ].slice(0, 200);
