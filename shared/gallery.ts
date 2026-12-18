import { z } from "zod";

export type GallerySource = { id: string; label: string; searchable: boolean; numbered?: boolean };

export type GalleryItem = {
  key: string;
  name: string;
  tags: string[];
  tagGroups?: Record<string,string[]>;
  width: number;
  height: number;
};

export type GalleryPage = {
  items: GalleryItem[];
  next: string | null;
  queryUsed?: string;
  received?: number;
  total?:number;
  cached?: boolean;
  warning?: string;
};

export type GallerySuggestion = {
  tag: string;
  translation?: string;
  category?: string;
  count?: number;
  countSource?: string;
  snapshot?: boolean;
  approximate?: boolean;
};

export const galleryRatings = ["g", "s", "q", "e"] as const;
export type GalleryRating = (typeof galleryRatings)[number];
export const galleryFiltersSchema = z.object({
  ratings: z.array(z.enum(galleryRatings)).max(4).optional(),
  age: z.enum(["1day", "3days", "1week", "1month", "1year"]).optional(),
  score: z.number().int().min(0).max(100000).optional(),
  favorites: z.number().int().min(0).max(100000).optional(),
  megapixels: z.number().int().min(1).max(100).optional(),
  shape: z.enum(["landscape", "portrait", "square", "wide"]).optional(),
  format: z.enum(["static", "gif", "png", "jpg", "webp"]).optional(),
  sort: z
    .enum(["newest", "oldest", "score", "favorites", "rank", "comments"])
    .optional(),
  match: z
    .enum([
      "partial_match_for_tags",
      "exact_match_for_tags",
      "title_and_caption",
    ])
    .optional(),
});
export type GalleryFilters = z.infer<typeof galleryFiltersSchema>;

export const nativeBooruSources = new Set(["safebooru", "yandere", "konachan"]);
export const isBooru = (source: string) =>
  source === "danbooru" || nativeBooruSources.has(source);

export const displayGalleryTag = (tag: string) => tag.replace(/_/g, " ");
export const galleryMatchKey = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s_()]+/g, "");

type SearchToken = { start: number; end: number; text: string };
/** Parenthesized works qualify a name, even in copied bilingual labels. */
export function galleryQueryTokens(value: string): SearchToken[] {
  const pattern = /[^\s(（]+(?:[ \t]*[(（][^()（）\r\n]*[)）]?)*(?=\s|$)|\S+/gu;
  return Array.from(value.matchAll(pattern), (match) => ({
    start: match.index,
    end: match.index + match[0].length,
    text: match[0],
  }));
}

export function galleryTokenAt(
  value: string,
  caret: number,
  whole: boolean,
): SearchToken {
  if (whole) return { start: 0, end: value.length, text: value };
  return (
    galleryQueryTokens(value).find(
      ({ start, end }) => start <= caret && caret <= end,
    ) ?? { start: caret, end: caret, text: "" }
  );
}

export function galleryTerm(text: string) {
  const normalized = text.normalize("NFKC").trim();
  const marker = /^[-~]/.test(normalized) ? normalized[0] : "";
  const body = normalized.slice(marker.length);
  const qualified = /^(.+?)[\s_]*\(([^()]*)\)?$/u.exec(body);
  return {
    marker,
    body,
    name: qualified?.[1] ?? body,
    work: qualified?.[2] ?? "",
  };
}

export function fillGalleryToken(
  value: string,
  token: SearchToken,
  tag: string,
  whole: boolean,
) {
  const left = value.slice(0, token.start);
  const right = value.slice(token.end);
  const fill = (whole ? "" : galleryTerm(token.text).marker) + tag;
  const gap = !whole && !/^\s/u.test(right) ? " " : "";
  return {
    value: left + fill + gap + right,
    caret: left.length + fill.length + (whole ? 0 : 1),
  };
}
