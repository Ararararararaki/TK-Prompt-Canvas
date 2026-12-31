import { canonicalSeriesQuery, seriesSearchNames, seriesQueryMatch } from "../shared/character-localization";
import fs from "node:fs/promises";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import crypto from "node:crypto";
import {
  characterReferenceSchema,
  type CharacterReference,
} from "../shared/model";
import {
  characterBrowseSchema,
  type CharacterPage,
  type CharacterSearch,
} from "../shared/characters";
import type { CharacterArtwork } from "./character-artwork";
import { tagKey } from "../shared/wd14-result";
import { localComfyUrl, requestJson, type HttpFetch } from "./http";
const norm = (s: string) => s.toLowerCase().replace(/[\s_()（）\-]+/g, "");
const strings = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((v): v is string => typeof v === "string").slice(0, 80)
    : [];
const aliasValues = (value: unknown) =>
  typeof value === "string" ? [value] : strings(value);
const mergeAliases = (...groups: Array<string[] | undefined>) =>
  [
    ...new Set(
      groups
        .flatMap((group) => group ?? [])
        .map((alias) => alias.trim())
        .filter((alias) => alias && alias.length <= 300),
    ),
  ].slice(0, 80);
function row(
  raw: any,
  source: "local" | "animadex",
  sourceUrl: string,
): CharacterReference | null {
  if (!raw || typeof raw !== "object") return null;
  const id = raw.slug ?? raw.s ?? raw.id,
    name = raw.name ?? raw.n ?? id;
  if (typeof id !== "string" || typeof name !== "string") return null;
  const all = strings(raw.tags ?? raw.g);
  const clothing =
    /(?:dress|shirt|skirt|sleeves?|uniform|jacket|coat|socks?|shoes?|boots?|gloves?|ribbon|tie|hat|weapon|gun|rifle|bag|armor|suit)/i;
  const parsed = characterReferenceSchema.safeParse({
    id,
    name,
    aliases: mergeAliases(
      aliasValues(raw.zh),
      aliasValues(raw.name_zh),
      aliasValues(raw.aliases),
    ),
    series: raw.series ?? raw.copyright_name ?? raw.cn ?? "",
    trigger: raw.trigger ?? raw.t ?? id,
    features: raw.features ?? all.filter((t) => !clothing.test(t)),
    outfit: raw.outfit ?? all.filter((t) => clothing.test(t)),
    source,
    sourceUrl,
    fetchedAt: new Date().toISOString(),
    thumb: raw.thumb ?? raw.thumb_url ?? raw.i ?? "",
  });
  return parsed.success ? parsed.data : null;
}
function records(raw: any): any[] {
  if (Array.isArray(raw)) return raw;
  for (const key of ["results", "characters", "items", "data"])
    if (Array.isArray(raw?.[key])) return raw[key];
  return [];
}
/** Public metadata only; no plugin code imports, host writes, or image uploads. */
export class CharacterCatalog {
  private entries = new Map<string, CharacterReference>();
  private cached: {
    file: string;
    mtime: number;
    aliasMtime: number;
    translationMtime: number;
    rows: { ref: CharacterReference; search: string }[];
  } | null = null;
  constructor(
    readonly root: string,
    readonly fetcher: HttpFetch,
    readonly comfyUrl: () => Promise<string>,
    private artwork?: CharacterArtwork,
  ) {}
  private get settings() {
    return path.join(this.root, "characters", "settings.json");
  }
  async localFile() {
    try {
      return String(
        JSON.parse(await fs.readFile(this.settings, "utf8")).file ?? "",
      );
    } catch (e: any) {
      if (e.code !== "ENOENT") throw Error("角色库配置读取失败，原文件保留");
      return "";
    }
  }
  private async load(file: string) {
    const stat = await fs.stat(file);
    if (stat.size > 128 * 1024 * 1024) throw Error("角色索引文件过大");
    const aliasFile = path.join(path.dirname(file), "anima_alias_index.json");
    const aliasStat = await fs.stat(aliasFile).catch((e: any) => {
      if (e.code !== "ENOENT") throw e;
      return null;
    });
    if (aliasStat && aliasStat.size > 64 * 1024 * 1024)
      throw Error("中文别名索引过大");
    const aliasMtime = aliasStat?.mtimeMs ?? 0;
    const dictionary = path.join(path.dirname(file), "data", "danbooru_tags_zh.json");
    const dictionaryStat = await fs.stat(dictionary).catch(()=>null);
    const translationMtime = dictionaryStat?.mtimeMs ?? 0;
    if (
      this.cached?.file === file &&
      this.cached.mtime === stat.mtimeMs &&
      this.cached.aliasMtime === aliasMtime &&
      this.cached.translationMtime === translationMtime
    )
      return this.cached.rows;
    const aliases = new Map<string, string[]>();
    if (aliasStat) {
      const index = JSON.parse(
        (await fs.readFile(aliasFile, "utf8")).replace(/^\uFEFF/, ""),
      );
      for (const entry of Object.values(index.characters ?? {}) as any[]) {
        if (typeof entry?.t === "string")
          aliases.set(norm(entry.t), strings(entry.zh));
      }
    }
    // Adjacent Toolkit's existing exact tag translations. Loose mined aliases are not display names.
    let translations: Record<string, unknown> = {};
    try {
      if (dictionaryStat && dictionaryStat.size <= 32 * 1024 * 1024) {
        const raw = JSON.parse(await fs.readFile(dictionary, "utf8"));
        if(raw && typeof raw === "object" && !Array.isArray(raw)) translations = raw;
      }
    } catch { /* standalone index remains fully usable */ }
    const bytes = await fs.readFile(file);
    const json = JSON.parse(
      (file.toLowerCase().endsWith(".gz")
        ? gunzipSync(bytes, { maxOutputLength: 64 * 1024 * 1024 })
        : bytes
      )
        .toString("utf8")
        .replace(/^\uFEFF/, ""),
    );
    const rows = records(json)
      .slice(0, 100000)
      .map((raw) => {
        const ref = row(raw, "local", file);
        if (!ref) return null;
        const localized = Object.hasOwn(translations, ref.id.replace(/ /g, "_").toLowerCase())
          ? translations[ref.id.replace(/ /g, "_").toLowerCase()] : undefined;
        if(typeof localized === "string" && /\p{Script=Han}/u.test(localized) && localized.length <= 300) ref.localizedName = localized;
        ref.aliases = mergeAliases(
          ref.aliases,
          aliases.get(norm(ref.id)),
          aliases.get(norm(ref.name)),
        );
        return {
          ref,
          search: norm(
            [
              ref.id,
              ref.name,
              ref.localizedName ?? "",
              ...seriesSearchNames(ref.series),
              ...ref.features,
              ...ref.outfit,
              ...ref.aliases,
            ].join(" "),
          ),
        };
      })
      .filter(Boolean) as { ref: CharacterReference; search: string }[];
    if (!rows.length)
      throw Error(
        "文件中没有可识别的角色记录；支持 Anima Animadex JSON / JSON.gz 索引",
      );
    this.cached = { file, mtime: stat.mtimeMs, aliasMtime, translationMtime, rows };
    return rows;
  }
  async connect(file: string) {
    file = path.resolve(file);
    await this.load(file);
    await fs.mkdir(path.dirname(this.settings), { recursive: true });
    try {
      const before = await fs.readFile(this.settings),
        backup = this.settings + `.backup-${Date.now()}`;
      await fs.writeFile(backup, before, { flag: "wx" });
      if (!(await fs.readFile(backup)).equals(before))
        throw Error("角色库设置备份校验失败");
    } catch (e: any) {
      if (e.code !== "ENOENT") throw e;
    }
    const temp = this.settings + ".tmp";
    await fs.writeFile(temp, JSON.stringify({ version: 1, file }));
    await fs.rename(temp, this.settings);
    return file;
  }
  private register(ref: CharacterReference) {
    const key = crypto
      .createHash("sha256")
      .update(ref.source + ":" + ref.id)
      .digest("hex")
      .slice(0, 32);
    this.entries.set(key, ref);
    return { key, character: ref };
  }
  async preview(key: string) {
    const ref = this.entries.get(key);
    if (!ref || !this.artwork) throw Error("人物预览不存在，请刷新人物库");
    return this.artwork.preview(ref);
  }
  async materialize(key: string) {
    const ref = this.entries.get(key);
    if (!ref || !this.artwork) throw Error("人物条目不存在，请刷新人物库");
    return this.artwork.materialize(ref);
  }
  async browse(
    input: unknown,
    canonical?: (query: string) => Promise<CharacterSearch>,
  ): Promise<CharacterPage> {
    const o = characterBrowseSchema.parse(input),
      file = await this.localFile();
    const result: CharacterPage = {
      items: [],
      total: 0,
      offset: o.offset,
      limit: o.limit,
      series: [],
      status: "empty",
      messages: [],
      source: o.online ? "Animadex 在线" : "Animadex 本地索引",
    };
    const localWork = file && o.query && !/[,，]/.test(o.query) ? (await this.load(file).catch(()=>[])).some(({ref})=>seriesQueryMatch(ref.series,o.query)) : false;
    if (!localWork && o.auto && canonical && o.query.length >= 2 && !/[,，]/.test(o.query)) {
      const lookup = await canonical(o.query);
      result.messages.push(...lookup.messages);
      if (lookup.results.length) {
        const localMatches = new Map<string, CharacterReference>();
        const refs = new Map(
          lookup.results.map((ref) => [tagKey(ref.id), ref]),
        );
        if (file) {
          try {
            const queryKey = norm(o.query);
            for (const { ref } of await this.load(file)) {
              const key = tagKey(ref.id);
              if (refs.has(key)) localMatches.set(key, ref);
              else if (
                [ref.name, ref.localizedName ?? "", ...seriesSearchNames(ref.series), ...(ref.aliases ?? [])].some(
                  (value) => norm(value) === queryKey,
                )
              )
                refs.set(key, ref);
            }
          } catch {
            // Canonical identity stays usable when the local artwork index is unavailable.
          }
        }
        const merged = [...refs.values()]
          .map((ref) => {
            const local = localMatches.get(tagKey(ref.id));
            return local
              ? {
                  ...ref,
                  name: local.name,
                  series: local.series,
                  localizedName: local.localizedName ?? ref.localizedName,
                  thumb: ref.thumb || local.thumb,
                  aliases: mergeAliases(ref.aliases, local.aliases),
                }
              : ref;
          });
        const facets = new Map<string, number>();
        for (const ref of merged)
          if (ref.series)
            facets.set(ref.series, (facets.get(ref.series) ?? 0) + 1);
        return {
          ...result,
          items: merged
            .filter((ref) => !o.series || ref.series === o.series)
            .slice(o.offset, o.offset + o.limit)
            .map((ref) => this.register(ref)),
          total: merged.filter((ref) => !o.series || ref.series === o.series).length,
          series: [...facets].map(([name, count]) => ({ name, count })),
          status: merged.some((ref) => !o.series || ref.series === o.series) ? "ready" : "empty",
          source: "Danbooru",
        };
      }
    }
    if (!o.online && file) {
      try {
        const terms = o.query.split(/[,，]/).map(norm).filter(Boolean),
          rows = (await this.load(file)).filter((r) =>
            localWork ? seriesQueryMatch(r.ref.series,o.query) : terms.every((q) => r.search.includes(q)),
          );
        const facets = new Map<string, number>();
        for (const r of rows)
          if (r.ref.series)
            facets.set(r.ref.series, (facets.get(r.ref.series) || 0) + 1);
        result.series = [...facets]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 300)
          .map(([name, count]) => ({ name, count }));
        const selected = rows.filter(
          (r) => !o.series || r.ref.series === o.series,
        );
        result.total = selected.length;
        result.items = selected
          .slice(o.offset, o.offset + o.limit)
          .map((r) => this.register(r.ref));
        result.status = result.items.length ? "ready" : "empty";
        return result;
      } catch (e) {
        result.messages.push(String(e));
      }
    }
    try {
      const params = new URLSearchParams({
        q: [canonicalSeriesQuery(o.query), o.series].filter(Boolean).join(", "),
        page: String(Math.floor(o.offset / o.limit) + 1),
        [o.online ? "page_size" : "limit"]: String(o.limit),
        sort: "count",
      });
      const url = o.online
        ? "https://animadex.net/api/characters/search?" + params
        : localComfyUrl(await this.comfyUrl()) +
          "/anima/animadex/search?" +
          params;
      const payload = await requestJson(
        this.fetcher,
        url,
        {},
        o.online ? 15000 : 3500,
      );
      if (payload.success === false) throw Error("本地角色库未就绪");
      const refs = records(payload)
        .map((raw) => row(raw, o.online ? "animadex" : "local", url))
        .filter((r): r is CharacterReference => !!r);
      result.items = refs.slice(0, o.limit).map((r) => this.register(r));
      result.total = Math.max(result.items.length, Number(payload.total) || 0);
      result.status = result.items.length ? "ready" : "empty";
      result.source = o.online ? "Animadex 在线" : "ComfyUI 本地角色库";
    } catch (e) {
      result.status = o.online ? "error" : "offline";
      result.messages.push(
        (o.online ? "Animadex 查询失败：" : "本地人物库未连接：") +
          (e instanceof Error ? e.message : String(e)),
      );
    }
    return result;
  }
  async mentioned(brief: string, cards: { name: string; text: string }[]) {
    const file = await this.localFile();
    if (!file) return [];
    const matches = new Map<string, Set<string>>();
    const rows = await this.load(file);
    const idsByTag = new Map(rows.map(({ ref }) => [tagKey(ref.id), ref.id]));
    for (const card of cards) {
      const tags = card.text
        .split(/[,，\n]/)
        .map((t) => idsByTag.get(tagKey(t)))
        .filter((t): t is string => !!t);
      if (tags.length)
        matches.set(
          card.name,
          new Set([...(matches.get(card.name) ?? []), ...tags]),
        );
    }
    for (const { ref } of rows) {
      for (const name of [ref.name, ref.id, ...(ref.aliases ?? [])]) {
        if (name.length < 2 || !brief.includes(name)) continue;
        const ids = matches.get(name) ?? new Set<string>();
        ids.add(ref.id);
        matches.set(name, ids);
      }
    }
    return [...matches]
      .filter(([, ids]) => ids.size === 1)
      .slice(0, 20)
      .map(([name, ids]) => name + "=" + [...ids][0]);
  }
  async search(query: string, online = false): Promise<CharacterSearch> {
    query = query.trim();
    if (!query || query.length > 160)
      throw Error("请输入 1–160 字的角色名称或作品名");
    const messages: string[] = [],
      results: CharacterReference[] = [];
    const file = await this.localFile();
    if (file) {
      try {
        const q = norm(query),
          rows = await this.load(file);
        const exactWork = rows.some(({ref})=>seriesQueryMatch(ref.series,query));
        results.push(
          ...rows
            .filter((r) => exactWork?seriesQueryMatch(r.ref.series,query):r.search.includes(q))
            .sort(
              (a, b) =>
                Number(norm(b.ref.id) === q || norm(b.ref.name) === q) -
                Number(norm(a.ref.id) === q || norm(a.ref.name) === q),
            )
            .slice(0, 12)
            .map((r) => r.ref),
        );
      } catch (e) {
        messages.push(String(e));
      }
    }
    if (!results.length) {
      try {
        const url =
          localComfyUrl(await this.comfyUrl()) +
          "/anima/animadex/search?q=" +
          encodeURIComponent(canonicalSeriesQuery(query)) +
          "&limit=12";
        const payload = await requestJson(this.fetcher, url, {}, 3500);
        if (payload.success === false) throw Error("角色库尚未就绪");
        results.push(
          ...(records(payload)
            .map((raw) => row(raw, "local", url))
            .filter(Boolean) as CharacterReference[]),
        );
      } catch {
        messages.push("本地 ComfyUI 角色库未连接；可连接离线索引继续查询。");
      }
    }
    if (!results.length && online) {
      try {
        const url =
          "https://animadex.net/api/characters/search?q=" +
          encodeURIComponent(canonicalSeriesQuery(query)) +
          "&page=1&page_size=12";
        const payload = await requestJson(this.fetcher, url, {}, 12000);
        results.push(
          ...(records(payload)
            .map((raw) => row(raw, "animadex", url))
            .filter(Boolean) as CharacterReference[]),
        );
      } catch (e) {
        messages.push(
          "Animadex 查询失败：" +
            (e instanceof Error ? e.message : "网络不可用"),
        );
        return { results, status: "error", messages, localFile: file };
      }
    }
    const unique = [...new Map(results.map((r) => [r.id, r])).values()].slice(
      0,
      12,
    );
    return {
      results: unique,
      status: unique.length ? "ready" : messages.length ? "offline" : "empty",
      messages,
      localFile: file,
    };
  }
}
