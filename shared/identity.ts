import type { CharacterReference } from "./model";
const key = (value: string) => value.trim().toLowerCase().replace(/\s+/g, "_");
const core =
  /(?:^|[_-])(?:hair|eyes?|halo|horns?|tail|skin(?:ned)?|fur|ears?|heterochromia|forehead_jewel|fang|ahoge|twintails|ponytail|braid)(?:[_-]|$)/i;
export function identityTags(ref: CharacterReference) {
  return [
    ...new Set(
      [
        ref.id,
        ...ref.trigger.split(","),
        ref.series,
        ...ref.features.filter((t) => core.test(key(t))),
      ]
        .map(key)
        .filter(Boolean),
    ),
  ];
}
export function retainIdentity(
  description: string,
  tags: string[],
  ref?: CharacterReference,
  replace = false,
  oldNames: string[] = [],
) {
  if (!ref) return { description, tags };
  const names = new Set(oldNames.map(key));
  const kept = replace
    ? tags.filter((t) => !core.test(key(t)) && !names.has(key(t)))
    : tags;
  const next = [...new Set([...kept, ...identityTags(ref)])];
  const name = ref.name;
  const has = (value: string) => key(description).includes(key(value));
  const caption =
    has(name) && (!ref.series || has(ref.series))
      ? description
      : description +
        ` The character is ${name}${ref.series ? ` from ${ref.series}` : ""}.`;
  return { description: caption.trim(), tags: next };
}
