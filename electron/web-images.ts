import crypto from "node:crypto";
import { lookup } from "node:dns/promises";
import { constants } from "node:fs";
import fs from "node:fs/promises";
import { BlockList, isIP } from "node:net";
import path from "node:path";
import sharp from "sharp";
import {
  AssetRegistry,
  MAX_INPUT_PIXELS,
  formatImageDecodeError,
} from "./assets";
import { responseBytes, type HttpFetch } from "./http";
import type { Imported } from "../shared/bridge";
import { assetMetadataSchema } from "../shared/model";
import type { Asset } from "../shared/model";

const imageLimit = 64 * 1024 * 1024;
const blocked = new BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 3],
] as const)
  blocked.addSubnet(address, prefix);
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
blocked.addSubnet("2002::", 16, "ipv6");

async function publicImageUrl(raw: string) {
  const uri = new URL(raw);
  const host = uri.hostname.replace(/\.$/, "");
  if (
    !["https:", "http:"].includes(uri.protocol) ||
    uri.username ||
    uri.password ||
    uri.port ||
    !host.includes(".") ||
    isIP(host) ||
    /\.(?:localhost|local|internal|home\.arpa)$/i.test(host)
  )
    throw Error("需要公开网站的图片地址");
  await lookup(host, { all: true, verbatim: true }).then((addresses) => {
    if (
      !addresses.length ||
      addresses.some(({ address, family }) =>
        family === 6
          ? !globalV6.check(address, "ipv6") || blocked.check(address, "ipv6")
          : blocked.check(address),
      )
    )
      throw Error("图片地址指向本机或内部网络");
  });
  uri.hash = "";
  return uri;
}

async function download(raw: string, fetcher: HttpFetch, signal: AbortSignal) {
  let address = raw;
  for (let hop = 0; hop < 5; hop++) {
    const url = await publicImageUrl(address);
    if (signal.aborted) throw Error("网页图片下载超时");
    const response = await fetcher(url.href, {
      redirect: "manual",
      signal,
      headers: {
        Accept: "image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8",
        // AITag's public gallery uses a separate CDN that expects the gallery origin.
        Referer:
          url.hostname === "ai-img.10118899.xyz"
            ? "https://aitag.win/"
            : url.origin + "/",
      },
    });
    const location = response.headers.get("location");
    if ([301, 302, 303, 307, 308].includes(response.status) && location) {
      address = new URL(location, url).href;
      continue;
    }
    if (response.status === 401 || response.status === 403)
      throw Error("网站限制直接下载。可在浏览器复制图片，再到画布按 Ctrl+V");
    if (!response.ok) throw Error("网站返回 HTTP " + response.status);
    const contentType = response.headers.get("content-type") ?? "";
    if (
      contentType &&
      !/^(?:image\/|application\/octet-stream\b)/i.test(contentType)
    )
      throw Error("这个链接没有返回图片，请从网页拖动图片本身");
    return {
      bytes: await responseBytes(response, imageLimit),
      source: url.origin + url.pathname,
    };
  }
  throw Error("图片链接跳转次数过多");
}

export async function storeManagedImage(
  registry: AssetRegistry,
  bytes: Buffer,
  library: "web" | "gallery",
  name: string,
  metadata: Asset["metadata"],
) {
  const image = await sharp(bytes, {
    limitInputPixels: MAX_INPUT_PIXELS,
  })
    .metadata()
    .catch((error) => {
      throw formatImageDecodeError(error);
    });
  const format =
    image.format === "heif" && image.compression === "av1"
      ? "avif"
      : image.format;
  if (
    !format ||
    !["png", "jpeg", "webp", "gif", "tiff", "avif"].includes(format) ||
    !image.width ||
    !image.height
  )
    throw Error("网站没有返回可用的位图");
  const hash = crypto.createHash("sha256").update(bytes).digest("hex");
  const folder = path.join(registry.root, "library", library);
  const file = path.join(folder, hash + "." + format);
  await fs.mkdir(folder, { recursive: true });
  const temp = path.join(folder, crypto.randomUUID() + ".tmp");
  await fs.writeFile(temp, bytes, { flag: "wx" });
  try {
    await fs.copyFile(temp, file, constants.COPYFILE_EXCL);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  } finally {
    await fs.unlink(temp);
  }
  const registered = await registry.register(file);
  if (registered.hash !== hash) throw Error("本地素材内容已变化");
  const original = registry.entries.get(registered.id)!;
  const asset = {
    ...registered,
    name: name.slice(0, 180),
    managed: true,
    metadata: assetMetadataSchema.parse({
      ...registered.metadata,
      ...metadata,
      layoutLabel: "reference",
    }),
  };
  registry.entries.set(asset.id, { ...original, asset });
  return asset;
}

export async function importWebImages(
  registry: AssetRegistry,
  fetcher: HttpFetch,
  urls: string[],
): Promise<Imported> {
  const result: Imported = { assets: [], errors: [] };
  const imported = new Set<string>();
  const signal = AbortSignal.timeout(22000);
  for (const raw of new Set(urls)) {
    try {
      const { bytes, source } = await download(raw, fetcher, signal);
      const hash = crypto.createHash("sha256").update(bytes).digest("hex");
      if (imported.has(hash)) continue;
      const filename = path.basename(new URL(source).pathname);
      const asset = await storeManagedImage(
        registry,
        bytes,
        "web",
        filename || "网页图片",
        {
          description: "",
          tags: [],
          category: "",
          layoutLabel: "reference",
          provenance: {
            library: "网页图片",
            source: source.slice(0, 2000),
            license: "Source website reference",
            author: "",
          },
        },
      );
      result.assets.push(asset);
      imported.add(hash);
    } catch (error) {
      result.errors.push(
        error instanceof Error ? error.message : String(error),
      );
      if (signal.aborted) break;
    }
  }
  return result;
}
