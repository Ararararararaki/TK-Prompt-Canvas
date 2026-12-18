import crypto from "node:crypto";
import sharp from "sharp";
import { z } from "zod";
import {
  localComfyUrl,
  requestJson,
  responseBytes,
  type HttpFetch,
} from "./http";
import { storeManagedImage } from "./web-images";
import {
  MAX_INPUT_PIXELS,
  formatImageDecodeError,
  type AssetRegistry,
} from "./assets";
import {
  galleryFiltersSchema,
  galleryMatchKey,
  galleryQueryTokens,
  galleryTerm,
  isBooru,
  nativeBooruSources,
  type GalleryItem,
  type GalleryPage,
  type GallerySource,
  type GallerySuggestion,
} from "../shared/gallery";
import { galleryParameters, galleryRatingAllowed } from "./gallery-query";
import { GalleryPageCache, type GalleryPicture } from "./gallery-cache";

export const gallerySearchInput = z.object({
  source: z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/),
  query: z.string().max(250),
  cursor: z.string().max(800).nullish(),
  filters: galleryFiltersSchema.optional(),
  preferCache: z.boolean().optional(),
  requestId: z.string().min(1).max(120).optional(),
});
export const gallerySuggestInput = gallerySearchInput
  .pick({ source: true, query: true })
  .extend({
    charactersOnly: z.boolean().optional(),
  });

const sourceList = z.object({
  sources: z
    .array(
      z.object({
        id: gallerySearchInput.shape.source,
        label: z.string().min(1).max(200),
        capabilities: z.object({ query: z.boolean().optional(),page_numbers:z.boolean().optional() }).optional(),
      }),
    )
    .max(50),
});
const postList = z.object({
  warnings:z.array(z.string()).optional().catch(undefined),total:z.number().nonnegative().optional().catch(undefined),
  items: z.array(z.unknown()).optional(),
  posts: z.array(z.unknown()).optional(),
  next_cursor: z.union([z.string().max(800), z.number()]).nullish(),
});
const postSchema = z.object({
  id: z.union([z.string(), z.number()]),
  rating: z.string().nullish(),
  preview_url: z.string().nullish(),
  full_url: z.string().nullish(),
  preview_file_url: z.string().nullish(),
  sample_url: z.string().nullish(),
  sample_file_url: z.string().nullish(),
  large_file_url: z.string().nullish(),
  file_url: z.string().nullish(),
  source_url: z.string().nullish(),
  width: z.number().nullish(),
  height: z.number().nullish(),
  image_width: z.number().nullish(),
  image_height: z.number().nullish(),
  tags: z.array(z.string()).nullish(),
  tag_string: z.string().nullish(),
  tag_string_character:z.string().nullish(),
  tag_string_artist:z.string().nullish(),
  tag_string_copyright:z.string().nullish(),
  tag_string_meta:z.string().nullish(),
  tag_string_general:z.string().nullish(),
  prompt: z.string().nullish(),
});
const pageLimit = 24;
const han = /\p{Script=Han}/u;
const suggestionRowSchema = z.object({
  tag: z.string().min(1).max(250),
  translation: z.string().max(250).nullish(),
  series: z.string().max(250).nullish(),
  category: z.string().max(40).nullish(),
  postCount: z.number().int().nonnegative().nullish(),
  count_is_snapshot: z.boolean().optional(),
});
const suggestionsSchema = z.object({
  suggestionDetails: z.array(suggestionRowSchema).optional(),
  suggestions: z.array(z.string().max(250)).optional(),
});
const fuzzySchema = z.object({
  corrected: z.string().max(250),
  changed: z.boolean(),
});
const metadataTags = z.array(
  z.object({
    name: z.string().min(1).max(250),
    category: z.number().int(),
    post_count: z.number().int().nonnegative(),
    is_deprecated: z.boolean(),
  }),
);
const wikiNames = z.array(
  z.object({
    title: z.string().min(1).max(250),
    other_names: z.array(z.string()),
  }),
);

function pictureUrl(value: string | null | undefined) {
  if (!value || value.length > 8192) return "";
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port
      ? url.href
      : "";
  } catch {
    return "";
  }
}

type Picture = GalleryPicture;
type GalleryImage = { bytes: Buffer; type: string };
type GalleryImageSize = "thumb" | "hover" | "full";

export class ToolkitGallery {
  private pictures = new Map<string, Picture>();
  private cache: GalleryPageCache;
  private images = new Map<string, GalleryImage>();
  private imageBytes = 0;
  private imageQueue = new Map<string, Promise<GalleryImage>>();
  private thumbnailSlots = 0;
  private thumbnailWait: (() => void)[] = [];
  private requests = new Map<string, AbortController>();
  private completions = new Map<
    string,
    { expires: number; result: Promise<GallerySuggestion[]> }
  >();

  constructor(
    private registry: AssetRegistry,
    private fetcher: HttpFetch,
    private comfyUrl: () => Promise<string>,
  ) {
    this.cache = new GalleryPageCache(registry.root);
  }

  private async json(
    host: string,
    route: string,
    timeout = 20000,
    signal?: AbortSignal,
  ) {
    try {
      const response = await this.fetcher(host + route, {
        redirect: "error",
        signal: signal
          ? AbortSignal.any([signal, AbortSignal.timeout(timeout)])
          : AbortSignal.timeout(timeout),
      });
      if (!response.ok) {
        const detail = (
          await responseBytes(new Response(response.body), 4096).catch(() =>
            Buffer.alloc(0),
          )
        ).toString("utf8");
        let message = "HTTP " + response.status;
        try {
          const payload = JSON.parse(detail);
          if (typeof payload?.error === "string") message = payload.error;
        } catch {}
        throw Error(message);
      }
      return JSON.parse(
        (await responseBytes(response, 4 * 1024 * 1024)).toString("utf8"),
      );
    } catch (error) {
      throw Error(
        (/ERR_CONNECTION_REFUSED|ECONNREFUSED/.test(String(error))?"画廊服务未连接，请检查绘世和工作区中的服务地址。":"Toolkit 画廊：") +
          (error instanceof Error ? error.message : String(error)),
      );
    }
  }

  private async list(
    host: string,
    signal?: AbortSignal,
  ): Promise<GallerySource[]> {
    const data = sourceList.parse(
      await this.json(host, "/anima/gallery/sources", 20000, signal),
    );
    return [
      { id: "danbooru", label: "D 站（Danbooru）", searchable: true, numbered:true },
      ...data.sources
        .filter((source) => source.id !== "danbooru")
        .map((source) => ({
          id: source.id,
          label: source.id === "pixiv" ? "P 站（Pixiv）" : source.label,
          searchable: source.capabilities?.query !== false,
          numbered: source.capabilities?.page_numbers ?? (isBooru(source.id)||source.id==="pixiv"),
        })),
    ];
  }

  async sources() {
    return this.list(localComfyUrl(await this.comfyUrl()));
  }

  async suggest({
    source,
    query,
    charactersOnly,
  }: z.infer<typeof gallerySuggestInput>): Promise<GallerySuggestion[]> {
    const term = query.trim();
    if (!term || !(isBooru(source) || source === "pixiv")) return [];
    const host = localComfyUrl(await this.comfyUrl());
    const key = JSON.stringify([host, source, term, charactersOnly]);
    const previous = this.completions.get(key);
    if (previous && previous.expires > Date.now()) return previous.result;
    const entry = {
      expires: Date.now() + 6 * 60 * 1000,
      result: this.complete(host, source, term, !!charactersOnly)
        .then((rows) => {
          if (!rows.length) entry.expires = Date.now() + 15000;
          return rows;
        })
        .catch((error) => {
          if (this.completions.get(key) === entry) this.completions.delete(key);
          throw error;
        }),
    };
    this.completions.set(key, entry);
    while (this.completions.size > 240)
      this.completions.delete(this.completions.keys().next().value!);
    return entry.result;
  }

  private async suggestionRows(
    host: string,
    source: string,
    term: string,
    timeout = 6500,
  ): Promise<GallerySuggestion[]> {
    const route =
      source === "danbooru"
        ? "/anima/danbooru/suggest"
        : `/anima/gallery/${source}/suggest`;
    const response = suggestionsSchema.parse(
      await this.json(
        host,
        route + "?" + new URLSearchParams({ q: term, limit: "20" }),
        timeout,
      ),
    );
    const details: z.infer<typeof suggestionRowSchema>[] = response
      .suggestionDetails?.length
      ? response.suggestionDetails
      : (response.suggestions ?? []).map((tag) => ({ tag }));
    return details.slice(0, 24).map(
      (row) =>
        ({
          tag: row.tag,
          translation: row.translation || undefined,
          category:
            row.series && /_\(/u.test(row.tag)
              ? "character"
              : row.category || undefined,
          count: row.postCount ?? undefined,
          countSource: source,
          snapshot: row.count_is_snapshot,
        }) satisfies GallerySuggestion,
    );
  }

  private metadata(route: string, params: Record<string, string>) {
    return requestJson(
      this.fetcher,
      "https://danbooru.donmai.us/" + route + "?" + new URLSearchParams(params),
      { headers: { Accept: "application/json" } },
      4000,
    );
  }

  private async currentTag(tag: string): Promise<GallerySuggestion | null> {
    const reply = metadataTags.parse(
      await this.metadata("tags.json", {
        "search[name_or_alias_matches]": tag,
        "search[order]": "count",
        only: "name,category,post_count,is_deprecated",
        limit: "4",
      }),
    );
    const entry = reply.find((row) => !row.is_deprecated);
    if (!entry) return null;
    const categories = [
      "general",
      "artist",
      "",
      "copyright",
      "character",
      "meta",
    ];
    return {
      tag: entry.name,
      category: categories[entry.category],
      count: entry.post_count,
      countSource: "danbooru",
    };
  }

  private async complete(
    host: string,
    source: string,
    term: string,
    charactersOnly: boolean,
  ): Promise<GallerySuggestion[]> {
    if (source === "pixiv")
      return (await this.suggestionRows(host, source, term)).slice(0, 12);
    const { body, name, work } = galleryTerm(term);
    if (!body || /[:*]/.test(body)) return [];
    const lookup = work && (han.test(body) || /\s/.test(body)) ? name : body;
    const bilingual = this.suggestionRows(host, "danbooru", lookup);
    const native =
      nativeBooruSources.has(source) && !han.test(lookup)
        ? this.suggestionRows(host, source, lookup, 1800)
        : undefined;
    const [bilingualReply, nativeReply] = await Promise.allSettled([
      bilingual,
      native,
    ]);
    const local =
      bilingualReply.status === "fulfilled" ? bilingualReply.value : [];
    const nativeRows =
      nativeReply.status === "fulfilled" ? (nativeReply.value ?? []) : [];
    const rows = new Map(local.map((row) => [row.tag, row]));
    for (const row of nativeRows) {
      const previous = rows.get(row.tag);
      rows.set(row.tag, {
        ...row,
        translation: row.translation || previous?.translation,
      });
    }
    const qualifiers = new Set(work ? [galleryMatchKey(work)] : []);
    const matchesWork = (row: GallerySuggestion) =>
      !qualifiers.size ||
      [...qualifiers].some((key) =>
        [row.tag, row.translation || ""].some((value) =>
          galleryMatchKey(value).includes(key),
        ),
      );
    if (han.test(work) && ![...rows.values()].some(matchesWork)) {
      const works = await this.suggestionRows(
        host,
        "danbooru",
        work,
        2200,
      ).catch(() => []);
      for (const row of works)
        if (
          !row.tag.includes("(") &&
          galleryMatchKey(row.translation || "") === galleryMatchKey(work)
        )
          qualifiers.add(galleryMatchKey(row.tag));
    }

    const eligible = [...rows.values()].filter(matchesWork);
    const translation = (row: GallerySuggestion) =>
      work &&
      han.test(work) &&
      row.translation &&
      !galleryTerm(row.translation).work
        ? `${row.translation} (${work})`
        : row.translation;
    if (han.test(name) && name.length >= 2) {
      // The local Toolkit index can retain renamed or miscategorised tags.
      const candidates = eligible
        .filter((row) => row.snapshot && row.tag.includes("_("))
        .slice(0, 4);
      const hasCharacter = eligible.some(
        (row) => !row.snapshot && row.category === "character",
      );
      const wiki =
        !hasCharacter &&
        !candidates.length &&
        (charactersOnly || !eligible.length)
          ? this.metadata("wiki_pages.json", {
              "search[other_names_match]": `*${name}*`,
              "search[is_deleted]": "false",
              only: "title,other_names",
              limit: "8",
            })
              .then((result) => wikiNames.parse(result))
              .catch(() => [])
          : Promise.resolve([]);
      const suggestions = await Promise.all(
        candidates.map(async (row) => {
          const current = await this.currentTag(row.tag).catch(() => null);
          return current ? { ...current, translation: translation(row) } : row;
        }),
      );
      const newest = new Map(
        candidates.map((row, index) => [row.tag, suggestions[index]]),
      );
      for (let index = 0; index < eligible.length; index++) {
        const row = eligible[index];
        eligible[index] = newest.get(row.tag) ?? {
          ...row,
          translation: translation(row),
        };
      }
      const matchingPages = (await wiki)
        .filter(
          ({ title, other_names }) =>
            other_names.some(
              (alias) =>
                galleryMatchKey(galleryTerm(alias).name) ===
                galleryMatchKey(name),
            ) &&
            other_names.some((alias) =>
              matchesWork({ tag: title, translation: alias }),
            ),
        )
        .slice(0, 4);
      const fromWiki = await Promise.all(
        matchingPages.map(async ({ title }) => {
          const current = await this.currentTag(title).catch(() => null);
          return (
            current && {
              ...current,
              translation: work ? `${name} (${work})` : name,
            }
          );
        }),
      );
      for (const row of fromWiki) if (row) eligible.push(row);
    }
    const matching = [
      ...new Map(eligible.map((row) => [row.tag, row])).values(),
    ].filter((row) => !charactersOnly || row.category === "character");
    const rank = (row: GallerySuggestion) => {
      if (
        [row.tag, row.translation || ""].some(
          (value) => galleryMatchKey(value) === galleryMatchKey(body),
        )
      )
        return 0;
      if (
        [row.tag, row.translation || ""].some(
          (value) =>
            galleryMatchKey(galleryTerm(value).name) === galleryMatchKey(name),
        )
      )
        return 1;
      return 2;
    };
    if (matching.length)
      return matching
        .sort((a, b) => rank(a) - rank(b) || (b.count ?? 0) - (a.count ?? 0))
        .slice(0, 12);
    if (
      source === "danbooru" &&
      !charactersOnly &&
      !qualifiers.size &&
      /^[a-z0-9_'-]{4,80}$/i.test(body)
    ) {
      const fuzzy = await this.fuzzy(host, body).catch(() => null);
      if (fuzzy?.changed && /^\S+$/.test(fuzzy.corrected)) {
        const matches = await this.suggestionRows(
          host,
          source,
          fuzzy.corrected,
        ).catch(() => []);
        const verified = matches.find((row) => row.tag === fuzzy.corrected);
        return [{ ...verified, tag: fuzzy.corrected, approximate: true }];
      }
    }
    return [];
  }

  private async fuzzy(host: string, keyword: string) {
    return fuzzySchema.parse(
      await this.json(
        host,
        "/anima/danbooru/fuzzy?" + new URLSearchParams({ tags: keyword }),
        6500,
      ),
    );
  }

  cancel(requestId: string) {
    const controller = this.requests.get(requestId);
    controller?.abort();
    this.requests.delete(requestId);
    return !!controller;
  }

  async search(
    input: z.infer<typeof gallerySearchInput>,
  ): Promise<GalleryPage> {
    const controller = new AbortController();
    if (input.requestId) {
      this.cancel(input.requestId);
      this.requests.set(input.requestId, controller);
    }
    try {
      const host = localComfyUrl(await this.comfyUrl());
      const filters = Object.fromEntries(
        Object.entries(input.filters ?? {}).sort(),
      );
      const key = this.cache.key([
        "tags-v2",...(input.source==="pixiv"?["full-works-v2"]:[]),host,
        input.source,
        input.query.trim(),
        input.cursor ?? null,
        filters,
      ]);
      if (input.preferCache) {
        const saved = await this.cache.page(key);
        controller.signal.throwIfAborted();
        if (
          saved &&
          saved.pictures.every((picture) => picture.host === host) &&
          saved.page.items.every((item) =>
            saved.pictures.some((picture) => picture.item.key === item.key),
          )
        ) {
          for (const picture of saved.pictures)
            this.pictures.set(picture.item.key, picture);
          return { ...saved.page, cached: true };
        }
      }
      const result = await this.searchPage(input, host, controller.signal);
      controller.signal.throwIfAborted();
      const pictures = result.items.map((item) => this.pictures.get(item.key)!);
      try {
        await this.cache.save(key, result, pictures);
        if (result.queryUsed && result.queryUsed !== input.query.trim()) {
          const alias = this.cache.key([
            "tags-v2",...(input.source==="pixiv"?["full-works-v2"]:[]),host,
            input.source,
            result.queryUsed,
            input.cursor ?? null,
            filters,
          ]);
          await this.cache.save(alias, result, pictures);
        }
      } catch {
        result.warning =
          "浏览结果已加载，但本机缓存未保存；重开时需要重新取图。";
      }
      return result;
    } finally {
      if (input.requestId && this.requests.get(input.requestId) === controller)
        this.requests.delete(input.requestId);
    }
  }

  private async searchPage(
    { source, query, cursor, filters = {} }: z.infer<typeof gallerySearchInput>,
    host: string,
    signal: AbortSignal,
  ): Promise<GalleryPage> {
    const chosen = (await this.list(host, signal)).find(
      (item) => item.id === source,
    );
    if (!chosen) throw Error("这个图源当前不可用");
    const keyword = query.trim();
    const danbooru = source === "danbooru";
    const numbered=cursor?.startsWith("page:") ? Number(cursor.slice(5)) : undefined;
    if(numbered!==undefined && (!chosen.numbered || !Number.isSafeInteger(numbered)||numbered<1||numbered>100000)) throw Error("该图源不支持这个页码");
    const page = numbered ?? (cursor ? Number(cursor) : 1);
    if (danbooru && (!Number.isSafeInteger(page) || page < 1 || page > 100000))
      throw Error("页码无效");

    let resolved = keyword;
    if (isBooru(source) && /[\p{Script=Han}(（]/u.test(keyword)) {
      let last = 0;
      const parts: string[] = [];
      for (const token of galleryQueryTokens(keyword)) {
        signal.throwIfAborted();
        parts.push(keyword.slice(last, token.start));
        last = token.end;
        const { body, name, marker, work } = galleryTerm(token.text);
        const bilingual = han.test(body);
        if ((!bilingual && !(work && /\s/u.test(body))) || /[:*]/.test(body)) {
          parts.push(token.text);
          continue;
        }
        const rows = await this.suggest({ source, query: body });
        const exact = rows.filter(
          ({ translation, tag }) =>
            galleryMatchKey(tag) === galleryMatchKey(body) ||
            (translation &&
              (work
                ? galleryMatchKey(translation) === galleryMatchKey(body)
                : galleryMatchKey(galleryTerm(translation).name) ===
                  galleryMatchKey(name))),
        );
        if (exact.length > 1)
          throw Error(`「${body}」有同名标签，请在联想中选择对应作品。`);
        if (!exact.length && work)
          throw Error(
            `没有确认「${body}」对应的标签，请从联想中选词或换个写法。`,
          );
        parts.push(exact[0] ? marker + exact[0].tag : token.text);
      }
      resolved = parts.join("") + keyword.slice(last);
    }
    const parameters = (term: string) => {
      const params=galleryParameters(
        source,
        chosen.searchable ? term : "",
        filters,
        source==="pixiv"?30:pageLimit,
        numbered===undefined?cursor:null,
      );
      if(numbered!==undefined) params.set("page",String(numbered));
      return params;
    };
    const route = danbooru
      ? "/anima/danbooru/posts"
      : `/anima/gallery/${source}/search`;
    const fetchPage = async (term: string) =>
      postList.parse(
        await this.json(host, route + "?" + parameters(term), 20000, signal),
      );
    let body = await fetchPage(resolved);
    let queryUsed = resolved === keyword ? undefined : resolved;
    if (danbooru && page === 1 && keyword && !body.posts?.length) {
      try {
        const fuzzy = await this.fuzzy(host, resolved);
        if (
          fuzzy.changed &&
          fuzzy.corrected &&
          fuzzy.corrected.split(/\s+/).length === resolved.split(/\s+/).length
        ) {
          const retry = await fetchPage(fuzzy.corrected);
          if (retry.posts?.length) {
            body = retry;
            queryUsed = fuzzy.corrected;
          }
        }
      } catch {
        // If Toolkit cannot correct the query, keep the exact search result.
      }
    }
    const posts = body.posts ?? body.items ?? [];
    const items = new Map<string, GalleryItem>();
    for (const raw of posts) {
      const result = postSchema.safeParse(raw);
      if (!result.success) continue;
      const post = result.data;
      if (!galleryRatingAllowed(source, post.rating, filters)) continue;
      const full = pictureUrl(
        post.full_url ?? post.file_url ?? post.large_file_url,
      );
      const preview =
        pictureUrl(post.preview_url ?? post.preview_file_url) || full;
      const sample = pictureUrl(
        post.sample_url ?? post.sample_file_url ?? post.large_file_url,
      );
      if (!preview || !full || /\.(?:webm|mp4|zip)(?:\?|$)/iu.test(full))
        continue;
      const id = String(post.id).slice(0, 120);
      const groups = [
        ["角色",post.tag_string_character],["作品",post.tag_string_copyright],
        ["画师",post.tag_string_artist],["通用",post.tag_string_general],["标记",post.tag_string_meta],
      ] as const;
      const tagGroups = Object.fromEntries(groups.filter(([,raw])=>raw).map(([label,raw])=>[
        label,raw!.trim().split(/\s+/).filter(Boolean).map(t=>t.slice(0,100)).slice(0,1000)
      ]));
      const tags = [...new Set([...(post.tags??[]),...(post.tag_string?.split(/\s+/)??[]),...Object.values(tagGroups).flat()])]
        .map((tag) => tag.trim().slice(0, 100))
        .filter(Boolean)
        .slice(0, 1000);
      const key = crypto
        .createHash("sha256")
        .update(JSON.stringify([host, source, id, full]))
        .digest("hex")
        .slice(0, 32);
      const item = {
        key,
        name: chosen.label + " #" + id,
        tags,
        ...(Object.keys(tagGroups).length ? {tagGroups} : {}),
        width: post.width ?? post.image_width ?? 0,
        height: post.height ?? post.image_height ?? 0,
      };
      this.pictures.delete(key);
      this.pictures.set(key, {
        host,
        source,
        sourceLabel: chosen.label,
        preview,
        sample: sample && sample !== full ? sample : undefined,
        full,
        item,
        origin: danbooru
          ? "https://danbooru.donmai.us/posts/" + encodeURIComponent(id)
          : pictureUrl(post.source_url) || full,
        prompt: post.prompt,
      });
      items.set(key, item);
    }
    while (this.pictures.size > 1000)
      this.pictures.delete(this.pictures.keys().next().value!);
    return {
      items: [...items.values()],received:posts.length,total:body.total, warning:body.warnings?.join(" · ")||undefined,
      queryUsed,
      next: danbooru
        ? posts.length >= pageLimit && page < 100000
          ? String(page + 1)
          : null
        : body.next_cursor != null && String(body.next_cursor) !== cursor
          ? source==="pixiv" && !keyword ? "page:"+((numbered??1)+1) : String(body.next_cursor)
          : null,
    };
  }

  private async getPicture(key: string) {
    const picture = this.pictures.get(key) ?? (await this.cache.picture(key));
    if (!picture || picture.host !== localComfyUrl(await this.comfyUrl()))
      throw Error("图片已离开当前结果，请重查画廊");
    this.pictures.set(key, picture);
    return picture;
  }

  private async fetchImage(picture: Picture, size: GalleryImageSize) {
    let address = size === "thumb" ? picture.preview : picture.full;
    if (size === "hover") {
      const transformed =
        picture.source === "civitai"
          ? picture.preview.replace(/\/width=\d+(?=[,/])/, "/width=1200")
          : picture.preview;
      address = picture.sample || (transformed === picture.preview ? picture.full : transformed);
    }
    const resizeHover = size === "hover" && address === picture.full;
    const route =
      picture.source === "danbooru"
        ? "/anima/danbooru/image"
        : `/anima/gallery/${picture.source}/image`;
    const response = await this.fetcher(
      picture.host + route + "?" + new URLSearchParams({ url: address }),
      {
        redirect: "error",
        signal: AbortSignal.timeout(25000),
      },
    );
    const type = response.headers.get("content-type")?.split(";", 1)[0] || "";
    if (!response.ok)
      throw Error("图源取图失败（HTTP " + response.status + "）");
    if (
      !/^image\/(?:jpeg|png|webp|gif|avif|bmp|tiff)$/i.test(type) &&
      type !== "application/octet-stream"
    )
      throw Error("图源没有返回可预览的位图");
    const limitMiB =
      size === "full" ? 64 : resizeHover ? 32 : size === "hover" ? 12 : 4;
    const bytes = await responseBytes(response, limitMiB * 1024 * 1024);
    if (!resizeHover) return { bytes, type };
    return {
      bytes: await sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS })
        .rotate()
        .resize({
          width: 1200,
          height: 1200,
          fit: "inside",
          withoutEnlargement: true,
        })
        .webp({ quality: 85 })
        .toBuffer()
        .catch((error) => {
          throw formatImageDecodeError(error);
        }),
      type: "image/webp",
    };
  }

  private async thumbnail(picture: Picture) {
    if (this.thumbnailSlots >= 4)
      await new Promise<void>((resolve) => this.thumbnailWait.push(resolve));
    else this.thumbnailSlots++;
    try {
      return await this.fetchImage(picture, "thumb");
    } finally {
      const next = this.thumbnailWait.shift();
      if (next) next();
      else this.thumbnailSlots--;
    }
  }

  private async previewImage(picture: Picture, size: GalleryImageSize) {
    const key = `${picture.item.key}:${size}`;
    const cached = this.images.get(key);
    if (cached) {
      this.images.delete(key);
      this.images.set(key, cached);
      return cached;
    }
    const pending = this.imageQueue.get(key);
    if (pending) return pending;
    const load = (
      size === "thumb"
        ? this.thumbnail(picture)
        : this.fetchImage(picture, size)
    )
      .then((value) => {
        if (size !== "full") {
          this.images.set(key, value);
          this.imageBytes += value.bytes.length;
          while (this.imageBytes > 32 * 1024 * 1024 || this.images.size > 300) {
            const oldest = this.images.keys().next().value!;
            this.imageBytes -= this.images.get(oldest)!.bytes.length;
            this.images.delete(oldest);
          }
        }
        return value;
      })
      .finally(() => this.imageQueue.delete(key));
    this.imageQueue.set(key, load);
    return load;
  }

  async preview(key: string, size: GalleryImageSize) {
    const { bytes, type } = await this.previewImage(
      await this.getPicture(key),
      size,
    );
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": type,
        "Cache-Control": "private, max-age=600",
      },
    });
  }

  async import(key: string,sample=false) {
    const picture = await this.getPicture(key);
    const { bytes } = await this.previewImage(picture, sample?"hover":"full");
    return storeManagedImage(
      this.registry,
      bytes,
      "gallery",
      picture.item.name,
      {
        description: picture.prompt?.slice(0, 10000) || "",
        tags: picture.item.tags.slice(0,100),
        layoutLabel: "reference",
        category: picture.sourceLabel.slice(0, 100),
        provenance: {
          library: "TK 多重画廊",
          source: picture.origin.slice(0, 2000),
          license: "",
          author: "",
        },
      },
    );
  }
}
