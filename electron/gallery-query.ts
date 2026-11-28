import {
  galleryRatings,
  isBooru,
  type GalleryFilters,
  type GalleryRating,
} from "../shared/gallery";

const shapes = {
  landscape: "ratio:>1",
  portrait: "ratio:<1",
  square: "ratio:>=0.9 ratio:<=1.1",
  wide: "ratio:>=1.5",
};
const danbooruOrder = {
  newest: "id_desc",
  oldest: "id_asc",
  score: "score",
  favorites: "favcount",
  rank: "rank",
  comments: "comment_count",
};
const civitaiOrder = {
  newest: "Newest",
  oldest: "Oldest",
  score: "Most Reactions",
  favorites: "Most Collected",
  rank: "Most Reactions",
  comments: "Most Comments",
};
const periods = {
  "1day": "Day",
  "1week": "Week",
  "1month": "Month",
  "1year": "Year",
};
const civitaiRatings = { g: "None", s: "Soft", q: "Mature", e: "X" };

function replaceMeta(input: string, keys: string[], addition: string[]) {
  return [
    ...input
      .split(/\s+/u)
      .filter(
        (token) =>
          token &&
          !keys.includes(
            token.replace(/^[-~]/, "").split(":")[0].toLowerCase(),
          ),
      ),
    ...addition,
  ].join(" ");
}

export function galleryParameters(
  source: string,
  keyword: string,
  filters: GalleryFilters,
  limit: number,
  cursor?: string | null,
) {
  const params = new URLSearchParams({ limit: String(limit) });
  const ratings = [...new Set(filters.ratings ?? ["g" as const])];
  if (source === "danbooru") {
    const extra: string[] = [];
    const keys = ["rating"];
    const add = (key: string, word: string) => {
      keys.push(key);
      extra.push(word);
    };
    if (ratings.length && ratings.length < galleryRatings.length)
      extra.push("rating:" + ratings.join(","));
    if (filters.age) add("age", "age:<" + filters.age);
    if (filters.score !== undefined) add("score", "score:>=" + filters.score);
    if (filters.favorites !== undefined)
      add("favcount", "favcount:>=" + filters.favorites);
    if (filters.megapixels) add("mpixels", "mpixels:>=" + filters.megapixels);
    if (filters.shape) add("ratio", shapes[filters.shape]);
    if (filters.format)
      add(
        "filetype",
        filters.format === "static"
          ? "-filetype:gif -filetype:mp4 -filetype:webm -filetype:zip"
          : "filetype:" + filters.format,
      );
    if (filters.sort) add("order", "order:" + danbooruOrder[filters.sort]);
    const tags = replaceMeta(keyword, keys, extra);
    if (tags.split(/\s+/u).length > 12)
      throw Error("D 站一条查询最多处理 12 个标签和筛选条件，请精简后重试。");
    params.set("tags", tags || "order:id_desc");
    params.set("page", cursor || "1");
    return params;
  }
  if (cursor) params.set("cursor", cursor);
  if (source === "civitai") {
    params.set("nsfw", civitaiRatings[ratings[0] ?? "g"]);
    if (filters.sort) params.set("sort", civitaiOrder[filters.sort]);
    if (filters.age && filters.age !== "3days")
      params.set("period", periods[filters.age]);
  } else if (source === "pixiv") {
    params.set("query", keyword);
    params.set(
      "nsfw",
      !ratings.length ? "all" : ratings[0] === "e" ? "r18" : "safe",
    );
    if (filters.favorites !== undefined)
      params.set("min_bookmark", String(filters.favorites));
    if (filters.match) params.set("target", filters.match);
    if (keyword && filters.sort === "oldest") params.set("sort", "date_asc");
    if (!keyword) {
      params.set("ranking", "1");
      if (filters.age === "1week") params.set("rank_mode", "weekly");
      if (filters.age === "1month") params.set("rank_mode", "monthly");
    }
  } else if (isBooru(source)) {
    const extra = [];
    if (filters.score !== undefined) extra.push("score:>=" + filters.score);
    if (filters.sort) {
      const field = filters.sort === "score" ? "score" : "id";
      const direction = filters.sort === "oldest" ? "asc" : "desc";
      extra.push(
        source === "safebooru"
          ? `sort:${field}:${direction}`
          : `order:${field}${direction === "asc" ? "_asc" : ""}`,
      );
    }
    params.set(
      "query",
      replaceMeta(
        keyword,
        ["rating", ...extra.map((tag) => tag.split(":")[0])],
        extra,
      ),
    );
    params.set("rating", ratings[0] ?? "g");
  } else if (keyword) params.set("query", keyword);
  return params;
}

export function galleryRatingAllowed(
  source: string,
  value: string | null | undefined,
  filters: GalleryFilters,
) {
  if (!value) return false;
  const rating = value.toLowerCase();
  const selected = filters.ratings ?? ["g"];
  let category: GalleryRating | undefined;
  if (source === "civitai") {
    category = galleryRatings.find(
      (key) => civitaiRatings[key].toLowerCase() === rating,
    );
  } else if (source === "pixiv") {
    category =
      rating === "all"
        ? "g"
        : ["r18", "r18g"].includes(rating)
          ? "e"
          : undefined;
  } else if (source === "yandere" || source === "konachan") {
    category =
      rating === "s" ? "g" : galleryRatings.find((key) => key === rating);
  } else {
    category = galleryRatings.find((key) => key === rating);
  }
  if (!category) return false;
  if (source === "civitai" || (isBooru(source) && source !== "danbooru"))
    return category === (selected[0] ?? "g");
  return !selected.length || selected.includes(category);
}
