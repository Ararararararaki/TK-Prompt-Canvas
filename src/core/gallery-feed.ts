import type { GalleryItem } from "../../shared/gallery";

export type GalleryChunk = {
  received?:number;total?:number;
  index: number;
  cursor: string | null;
  items: GalleryItem[];
  next: string | null;
};

export function galleryFeedItems(chunks: GalleryChunk[]) {
  const seen = new Set<string>();
  return chunks.flatMap((chunk) =>
    chunk.items.flatMap((item) => {
      if (seen.has(item.key)) return [];
      seen.add(item.key);
      return [{ item, pageIndex: chunk.index }];
    }),
  );
}

export function galleryFeedNext(
  chunks: GalleryChunk[],
  known: (string | null)[],
  allowEmpty=false,
) {
  const next = chunks.at(-1)?.next;
  const last = chunks.at(-1);
  if (!allowEmpty && chunks.length > 1 && last?.items.length) {
    const earlier = new Set(
      chunks
        .slice(0, -1)
        .flatMap((chunk) => chunk.items.map((item) => item.key)),
    );
    if (last.items.every((item) => earlier.has(item.key))) return null;
  }
  return next && !known.includes(next) ? next : null;
}

export function galleryFeedStart(pages: (string | null)[], feedStart?: number) {
  return Math.max(0, Math.min(feedStart ?? pages.length - 1, pages.length - 1));
}

export function galleryFeedIndexes(
  pages: (string | null)[],
  feedStart?: number,
  loaded?: number[],
) {
  const start = galleryFeedStart(pages, feedStart);
  const indices = loaded?.length
    ? loaded
    : Array.from(
        { length: pages.length - start },
        (_, offset) => start + offset,
      );
  return [
    ...new Set(indices.filter((index) => index >= 0 && index < pages.length)),
  ].sort((a, b) => a - b);
}
