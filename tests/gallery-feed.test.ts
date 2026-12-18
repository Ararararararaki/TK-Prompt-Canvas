import { afterEach, expect, test } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { ToolkitGallery } from "../electron/gallery";
import { AssetRegistry, formatImageDecodeError } from "../electron/assets";
import {
  galleryFeedItems,
  galleryFeedNext,
  galleryFeedStart,
  galleryFeedIndexes,
  type GalleryChunk,
} from "../src/core/gallery-feed";

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0))
    await fs.rm(root, { recursive: true, force: true });
});
async function directory() {
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "tk-gallery-feed-test-"),
  );
  roots.push(root);
  return root;
}
const item = (key: string) => ({
  key,
  name: key,
  tags: [],
  width: 100,
  height: 150,
});

test("continuous pages deduplicate overlap, retain page targets, and stop repeated cursors or duplicate-only pages", () => {
  const chunks: GalleryChunk[] = [
    { index: 0, cursor: null, next: "p2", items: [item("a"), item("b")] },
    { index: 1, cursor: "p2", next: "p3", items: [item("b"), item("c")] },
  ];
  expect(
    galleryFeedItems(chunks).map(({ item, pageIndex }) => [
      item.key,
      pageIndex,
    ]),
  ).toEqual([
    ["a", 0],
    ["b", 0],
    ["c", 1],
  ]);
  expect(galleryFeedNext(chunks, [null, "p2"])).toBe("p3");
  expect(galleryFeedNext(chunks, [null, "p2", "p3"])).toBeNull();
  expect(
    galleryFeedNext(
      [
        ...chunks,
        { index: 2, cursor: "p3", next: "p4", items: [item("a"), item("c")] },
      ],
      [null, "p2", "p3"],
    ),
  ).toBeNull();
  expect(galleryFeedStart([null, "p2", "p3"])).toBe(2);
  expect(galleryFeedStart([null, "p2", "p3"], 0)).toBe(0);
  expect(galleryFeedStart([null], 99)).toBe(0);
  expect(galleryFeedIndexes([null, "p2", "p3", "p4"], 0, [0, 3])).toEqual([
    0, 3,
  ]);
  expect(galleryFeedIndexes([null, "p2", "p3"])).toEqual([2]);
});

test("a reopened gallery restores loaded pages and image indices without replaying searches, while refresh still uses the service", async () => {
  const root = await directory();
  const calls: string[] = [];
  let offline = false;
  const fetcher = async (input: string) => {
    const url = new URL(input);
    calls.push(url.pathname);
    if (url.pathname.endsWith("/image"))
      return new Response("preview", {
        headers: { "Content-Type": "image/png" },
      });
    if (offline) throw Error("offline");
    if (url.pathname.endsWith("/sources"))
      return Response.json({
        sources: [
          {
            id: "safebooru",
            label: "Safebooru",
            capabilities: { query: true },
          },
        ],
      });
    return Response.json({
      items: [
        {
          id: url.searchParams.get("cursor") || "first",
          rating: "g",
          width: 100,
          height: 150,
          preview_url: "https://example.com/preview.png",
          full_url: "https://example.com/full.png",
        },
      ],
      next_cursor: url.searchParams.get("cursor") ? null : "p2",
    });
  };
  const create = () =>
    new ToolkitGallery(
      new AssetRegistry(root),
      fetcher,
      async () => "http://127.0.0.1:8188",
    );
  const first = create();
  const page1 = await first.search({ source: "safebooru", query: "flower" });
  const page2 = await first.search({
    source: "safebooru",
    query: "flower",
    cursor: "p2",
  });
  offline = true;
  calls.length = 0;
  const reopened = create();
  await expect(
    reopened.search({
      source: "safebooru",
      query: "flower",
      preferCache: true,
    }),
  ).resolves.toMatchObject({ items: page1.items, next: "p2", cached: true });
  await expect(
    reopened.search({
      source: "safebooru",
      query: "flower",
      cursor: "p2",
      preferCache: true,
    }),
  ).resolves.toMatchObject({ items: page2.items, next: null, cached: true });
  expect(calls).toEqual([]);
  // Image indices also survive when their result page has not yet been restored.
  expect(await (await create().preview(page1.items[0].key, "thumb")).text()).toBe(
    "preview",
  );
  await expect(
    reopened.search({ source: "safebooru", query: "flower" }),
  ).rejects.toThrow("offline");
});

test("canceling an outdated gallery search aborts its HTTP request without canceling another gallery node", async () => {
  const root = await directory();
  let started!: () => void;
  const waiting = new Promise<void>((resolve) => {
    started = resolve;
  });
  let wasAborted = false;
  const gallery = new ToolkitGallery(
    new AssetRegistry(root),
    async (input, init) => {
      const url = new URL(input);
      if (url.pathname.endsWith("/sources"))
        return Response.json({
          sources: [{ id: "safebooru", label: "Safebooru" }],
        });
      if (url.searchParams.get("query") === "slow") {
        started();
        return await new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener(
            "abort",
            () => {
              wasAborted = true;
              reject(Error("request aborted"));
            },
            { once: true },
          );
        });
      }
      return Response.json({ items: [], next_cursor: null });
    },
    async () => "http://127.0.0.1:8188",
  );
  const slow = gallery.search({
    source: "safebooru",
    query: "slow",
    requestId: "sidebar:1",
  });
  const rejected = expect(slow).rejects.toThrow("request aborted");
  await waiting;
  const other = gallery.search({
    source: "safebooru",
    query: "fast",
    requestId: "node:1",
  });
  expect(gallery.cancel("sidebar:1")).toBe(true);
  await rejected;
  await expect(other).resolves.toMatchObject({ items: [], next: null });
  expect(wasAborted).toBe(true);
  expect(gallery.cancel("sidebar:1")).toBe(false);
});

test("gallery hover preview and original import handle >48MP high-resolution images without hitting pixel limit", async () => {
  const root = await directory();
  const largePng = await sharp({
    create: {
      width: 7200,
      height: 7200,
      channels: 3,
      background: { r: 64, g: 120, b: 196 },
    },
  })
    .png({ compressionLevel: 9 })
    .toBuffer();
  const secondPng = await sharp({
    create: {
      width: 6400,
      height: 6000,
      channels: 3,
      background: { r: 190, g: 92, b: 84 },
    },
  })
    .png({ compressionLevel: 9 })
    .toBuffer();

  const gallery = new ToolkitGallery(
    new AssetRegistry(root),
    async (input) => {
      const url = new URL(input);
      if (url.pathname.endsWith("/sources"))
        return Response.json({
          sources: [{ id: "danbooru", label: "Danbooru", capabilities: { query: true } }],
        });
      if (url.pathname.endsWith("/image")) {
        const target = url.searchParams.get("url") || "";
        const body = target.includes("second") ? secondPng : largePng;
        return new Response(new Uint8Array(body), {
          headers: { "Content-Type": "image/png" },
        });
      }
      return Response.json({
        posts: [
          {
            id: 90001,
            rating: "g",
            image_width: 7200,
            image_height: 7200,
            preview_file_url: "https://example.com/first-preview.png",
            file_url: "https://example.com/first-full.png",
            tag_string: "1girl solo",
          },
          {
            id: 90002,
            rating: "g",
            image_width: 6400,
            image_height: 6000,
            preview_file_url: "https://example.com/second-preview.png",
            file_url: "https://example.com/second-full.png",
            tag_string: "1girl portrait " + Array.from({length:120},(_,i)=>"detail_"+i).join(" ") + " furry",
            tag_string_general: "portrait furry",
            tag_string_character: "example_character",
          },
        ],
      });
    },
    async () => "http://127.0.0.1:8188",
  );

  const page = await gallery.search({ source: "danbooru", query: "1girl" });
  expect(page.items).toHaveLength(2);

  expect(page.items[1].tags.indexOf("furry")).toBeGreaterThan(100);
  expect(page.items[1].tagGroups?.["角色"]).toEqual(["example_character"]);
  expect(page.items[1].tagGroups?.["通用"]).toContain("furry");
  const hover = await gallery.preview(page.items[0].key, "hover");
  expect(hover.headers.get("Content-Type")).toBe("image/webp");
  const hoverMeta = await sharp(Buffer.from(await hover.arrayBuffer())).metadata();
  expect(hoverMeta.width).toBe(1200);
  expect(hoverMeta.height).toBe(1200);

  const firstAsset = await gallery.import(page.items[0].key);
  expect(firstAsset.width).toBe(7200);
  expect(firstAsset.height).toBe(7200);
  expect(firstAsset.managed).toBe(true);

  const secondAsset = await gallery.import(page.items[1].key);
  expect(secondAsset.width).toBe(6400);
  expect(secondAsset.height).toBe(6000);
  expect(secondAsset.id).not.toBe(firstAsset.id);

  expect(formatImageDecodeError(Error("Input image exceeds pixel limit")).message).toContain(
    "图片像素尺寸过大",
  );
});
