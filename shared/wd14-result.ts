import type { Wd14Evidence } from "./model";

export const tagKey = (tag: string) =>
  tag.trim().toLowerCase().replace(/\s+/g, "_");
/** Category evidence is authoritative. Older projects can still retain namespaced identity tags. */
export function characterTags(names: string[], tags: string[]) {
  const kept = [...new Set(tags.map(tagKey).filter(Boolean))];
  const known = new Set(names.map(tagKey));
  return kept.filter((t) => known.has(t) || /^[^\s,]+_\([^()]+\)$/.test(t));
}
/** WD14 is the initial result. The LLM must explicitly explain omissions, rather than silently discard it. */
export function mergeWd14(
  evidence: Wd14Evidence,
  existing: string[],
  added: string[] = [],
  rejected: { tag: string; reason: string }[] = [],
) {
  const removed = new Set(
    rejected.filter((r) => r.reason.trim()).map((r) => tagKey(r.tag)),
  );
  const identities = new Set(characterTags(evidence.characters, evidence.tags));
  return [
    ...new Set(
      [...evidence.tags, ...existing, ...added]
        .map(tagKey)
        .filter((t) => t && (identities.has(t) || !removed.has(t))),
    ),
  ];
}
export function retainWd14Names(
  description: string,
  names: string[],
  tags: string[],
) {
  const missing = characterTags(names, tags).filter((name) => {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return !new RegExp(`(?:^|[^a-z0-9_])${escaped}(?=$|[^a-z0-9_])`).test(
      description,
    );
  });
  return missing.length
    ? `${missing.join(", ")}, ${description.trim()}`
    : description;
}
