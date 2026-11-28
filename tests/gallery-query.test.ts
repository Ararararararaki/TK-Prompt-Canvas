import { expect, test } from "vitest";
import {
  fillGalleryToken,
  galleryQueryTokens,
  galleryTerm,
  galleryTokenAt,
} from "../shared/gallery";
import {
  galleryParameters,
  galleryRatingAllowed,
} from "../electron/gallery-query";
import { ToolkitGallery } from "../electron/gallery";
import { AssetRegistry } from "../electron/assets";

test("completion replaces the word under the caret and keeps qualifiers and neighboring tags", () => {
  const text = "1girl -莱瓦汀 （明日方舟） standing";
  expect(galleryQueryTokens(text).map((token) => token.text)).toEqual([
    "1girl",
    "-莱瓦汀 （明日方舟）",
    "standing",
  ]);
  const token = galleryTokenAt(text, 10, false);
  expect(galleryTerm(token.text)).toMatchObject({
    marker: "-",
    name: "莱瓦汀",
    work: "明日方舟",
  });
  const completed = fillGalleryToken(
    text,
    token,
    "laevatain_(arknights)",
    false,
  );
  expect(completed.value).toBe("1girl -laevatain_(arknights) standing");
  expect(completed.value.slice(completed.caret)).toBe("standing");
  expect(
    galleryQueryTokens("a_(wuthering_waves)_(cosplay) -simple_background").map(
      (token) => token.text,
    ),
  ).toEqual(["a_(wuthering_waves)_(cosplay)", "-simple_background"]);
  expect(
    fillGalleryToken(
      "Blue Archive",
      galleryTokenAt("Blue Archive", 4, true),
      "ブルーアーカイブ",
      true,
    ),
  ).toEqual({ value: "ブルーアーカイブ", caret: 8 });
});

test("Danbooru rating and advanced filters survive paging and override conflicting filter tokens", () => {
  const params = galleryParameters(
    "danbooru",
    "1girl rating:g score:>0 standing",
    {
      ratings: ["g", "s"],
      age: "1week",
      score: 100,
      favorites: 5,
      megapixels: 4,
      shape: "portrait",
      format: "gif",
      sort: "favorites",
    },
    24,
    "2",
  );
  expect(params.get("page")).toBe("2");
  expect(params.get("tags")).toBe(
    "1girl standing rating:g,s age:<1week score:>=100 favcount:>=5 mpixels:>=4 ratio:<1 filetype:gif order:favcount",
  );
  expect(
    galleryParameters("danbooru", "", { ratings: [] }, 24).get("tags"),
  ).toBe("order:id_desc");
  expect(galleryRatingAllowed("danbooru", "s", {})).toBe(false);
  expect(galleryRatingAllowed("danbooru", "s", { ratings: ["g", "s"] })).toBe(
    true,
  );
  expect(galleryRatingAllowed("danbooru", "q", { ratings: ["g", "s"] })).toBe(
    false,
  );
  expect(galleryRatingAllowed("danbooru", "q", { ratings: [] })).toBe(true);
});

test("native source filter settings do not send Danbooru syntax to Civitai or Pixiv", () => {
  expect(
    Object.fromEntries(
      galleryParameters(
        "civitai",
        "",
        { age: "1month", sort: "favorites" },
        24,
      ),
    ),
  ).toEqual({
    limit: "24",
    nsfw: "None",
    period: "Month",
    sort: "Most Collected",
  });
  expect(
    Object.fromEntries(
      galleryParameters(
        "pixiv",
        "初音ミク",
        {
          favorites: 500,
          match: "exact_match_for_tags",
        },
        24,
      ),
    ),
  ).toEqual({
    limit: "24",
    query: "初音ミク",
    nsfw: "safe",
    min_bookmark: "500",
    target: "exact_match_for_tags",
  });
  expect(
    galleryParameters("pixiv", "", { age: "1week" }, 24).get("rank_mode"),
  ).toBe("weekly");
  expect(galleryRatingAllowed("yandere", "s", {})).toBe(true);
  expect(galleryRatingAllowed("safebooru", "e", {})).toBe(false);
  expect(galleryRatingAllowed("civitai", "Soft", { ratings: ["s"] })).toBe(
    true,
  );
});

test("qualified Chinese names upgrade a snapshot alias and find newly indexed names by wiki alias", async () => {
  const gallery = new ToolkitGallery(
    new AssetRegistry("."),
    async (input) => {
      const url = new URL(input);
      if (url.pathname === "/anima/danbooru/suggest") {
        const name = url.searchParams.get("q");
        const entries =
          name === "明日方舟"
            ? [{ tag: "arknights", translation: "明日方舟" }]
            : name === "莱瓦汀"
              ? [
                  {
                    tag: "laevatein_(touhou)",
                    translation: "莱瓦汀",
                    category: "general",
                    count_is_snapshot: true,
                  },
                  {
                    tag: "laevatein_(arknights)",
                    translation: "莱瓦汀",
                    category: "general",
                    count_is_snapshot: true,
                  },
                ]
              : [];
        return Response.json({ suggestionDetails: entries });
      }
      if (url.pathname === "/wiki_pages.json")
        return Response.json([
          {
            title: "denia_(wuthering_waves)",
            other_names: ["达妮娅", "达妮娅(鸣潮)"],
          },
        ]);
      if (url.pathname === "/tags.json") {
        const query = url.searchParams.get("search[name_or_alias_matches]");
        const canonical =
          query === "laevatein_(arknights)" ? "laevatain_(arknights)" : query;
        return Response.json([
          {
            name: canonical,
            category: 4,
            post_count: 1042,
            is_deprecated: false,
          },
        ]);
      }
      throw Error(`Unexpected metadata route ${url.pathname}`);
    },
    async () => "http://127.0.0.1:8188",
  );
  const suggest = (query: string) =>
    gallery.suggest({ source: "danbooru", query, charactersOnly: true });
  await expect(suggest("莱瓦汀（明日方舟）")).resolves.toEqual([
    {
      tag: "laevatain_(arknights)",
      category: "character",
      translation: "莱瓦汀 (明日方舟)",
      countSource: "danbooru",
      count: 1042,
    },
  ]);
  await expect(suggest("达妮娅（鸣潮）")).resolves.toEqual([
    {
      tag: "denia_(wuthering_waves)",
      category: "character",
      translation: "达妮娅 (鸣潮)",
      countSource: "danbooru",
      count: 1042,
    },
  ]);
});
