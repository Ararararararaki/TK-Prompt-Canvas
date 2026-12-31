import { useState } from "react";
import type { ReactNode } from "react";

/** Portraits are for display, never an implicit diffusion input or an imported asset. */
export function stageCardArt(assetId?: string, portrait?: string) {
  return assetId ? "tkasset://image/" + assetId :
    portrait ? "tkasset://character/portrait?thumb=" + encodeURIComponent(portrait) : undefined;
}

export function StageCardArt({ assetId, portrait, className, fallback = null, alt = "" }: {
  assetId?: string; portrait?: string; className?: string; fallback?: ReactNode; alt?: string;
}) {
  const [failed, setFailed] = useState<string[]>([]);
  const src = [stageCardArt(assetId), stageCardArt(undefined, portrait)]
    .find((value): value is string => !!value && !failed.includes(value));
  return src ? <img src={src} alt={alt} className={className} draggable={false} loading="lazy"
    onError={() => setFailed((old) => old.includes(src) ? old : [...old, src])} /> : <>{fallback}</>;
}
