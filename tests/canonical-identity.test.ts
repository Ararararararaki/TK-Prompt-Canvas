import { expect, test } from "vitest";
import { finalDescription } from "../shared/prompt-content";
import {
  characterTags,
  mergeWd14,
  retainWd14Names,
} from "../shared/wd14-result";
import { retainIdentity } from "../shared/identity";
import {
  emptyProject,
  makeNode,
  decodeProject,
  characterReferenceSchema,
} from "../shared/model";
import { compileScene } from "../shared/moss/adapter";

test("Legacy humanized role prose and empty category evidence retain the exact token in editable and compiled results", () => {
  const p = emptyProject();
  p.canvas = { width: 1024, height: 1024, background: "#ffffff" };
  const token = "columbina_(genshin_impact)";
  p.nodes = [
    makeNode({
      id: "left",
      kind: "region",
      width: 400,
      height: 500,
      description: "Columbina from Genshin Impact wearing a white dress.",
      tags: [token, "white_dress"],
    }),
    makeNode({
      id: "right",
      kind: "region",
      x: 450,
      width: 400,
      height: 500,
      description: "A blue wooden chair.",
      tags: ["chair"],
    }),
  ];
  const before = p.nodes[0].description;
  expect(finalDescription(p.nodes[0])).toBe(token + ", " + before);
  const result = compileScene(decodeProject(JSON.parse(JSON.stringify(p))), {
    clip: true,
  });
  expect(result.prompt).toBeTruthy();
  const output = JSON.parse(result.prompt!);
  expect(output.items[0].caption).toBe(finalDescription(p.nodes[0]));
  expect(output.items[0].tags).toContain(token);
  expect(output.items[1].caption).not.toContain(token);
  expect(output.items[1].tags).not.toContain(token);
  expect(output.items[0].bbox).not.toEqual(output.items[1].bbox);
  expect(p.nodes[0].description).toBe(before);
});

test("Exact canonical names are not duplicated and rejection cannot silently anonymize a WD14 role", () => {
  const token = "hoshino_(blue_archive)";
  expect(retainWd14Names(token + ", A girl sits.", [token], [token])).toBe(
    token + ", A girl sits.",
  );
  expect(
    retainWd14Names("Hatsune Miku sings.", ["hatsune_miku"], ["hatsune_miku"]),
  ).toContain("hatsune_miku,");
  const evidence = {
    tags: [token, "blue_hair"],
    characters: [token],
    model: "wd14",
    crop: [0, 0, 1, 1] as [number, number, number, number],
  };
  expect(
    mergeWd14(
      evidence,
      [],
      [],
      [
        { tag: token, reason: "uncertain identity" },
        { tag: "blue_hair", reason: "hair is pink" },
      ],
    ),
  ).toEqual([token]);
});

test("An explicit replacement removes legacy namespaced identity and keeps only the new canonical role", () => {
  const old = "columbina_(genshin_impact)",
    next = "hoshino_(blue_archive)";
  const ref = characterReferenceSchema.parse({
    id: next,
    name: "Hoshino",
    series: "Blue Archive",
    trigger: next,
    features: ["pink_hair"],
    source: "manual",
  });
  const retained = retainIdentity(
    "A girl sitting by a window.",
    [old, "black_hair", "sitting"],
    ref,
    true,
    characterTags([], [old]),
  );
  const text = retainWd14Names(retained.description, [next], retained.tags);
  expect(retained.tags).not.toContain(old);
  expect(retained.tags).not.toContain("black_hair");
  expect(retained.tags).toContain("sitting");
  expect(text).toContain(next);
  expect(text).not.toContain(old);
});
