import type { CharacterReference, SceneNode } from "./model";
import { retainWd14Names } from "./wd14-result";

/** The editable per-image result and compiled caption share the same identity spelling. */
export function finalDescription(
  node: Pick<SceneNode, "description" | "text" | "kind" | "tags" | "analysis">,
  identity?: CharacterReference,
) {
  const prose =
    node.description.trim() ||
    (node.kind !== "prompt" ? node.text.trim() : "") ||
    node.tags.join(", ");
  return retainWd14Names(
    prose,
    [
      ...(node.analysis?.wd14?.characters ?? []),
      ...(identity ? [identity.id] : []),
    ],
    node.tags,
  );
}
