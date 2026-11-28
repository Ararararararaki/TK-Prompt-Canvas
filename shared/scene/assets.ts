import { makeNode, type Asset } from "../model";

/** One template-to-instance boundary for file import, library placement and drag. */
export function nodeFromAsset(asset: Asset, x = 0, y = 0, maxSize = 300) {
  const crop =
    asset.metadata?.crop ?? ([0, 0, 1, 1] as [number, number, number, number]);
  const sourceWidth = asset.width * crop[2],
    sourceHeight = asset.height * crop[3];
  const longest = Math.max(sourceWidth, sourceHeight);
  const scale =
    (asset.metadata?.preferredSize
      ? Math.min(maxSize, asset.metadata.preferredSize)
      : Math.min(maxSize, longest)) / longest;
  return makeNode({
    name: asset.name,
    sourceAssetId: asset.id,
    x,
    y,
    width: sourceWidth * scale,
    height: sourceHeight * scale,
    crop: [...crop],
    description: asset.metadata?.description ?? "",
    layoutLabel: asset.metadata?.layoutLabel ?? "object",
    // A reusable template is not an Entity. Each instance stays independent.
    entityId: null,
  });
}
