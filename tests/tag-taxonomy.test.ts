import { describe, expect, it } from "vitest";
import { classifyTag, lookupToolkitTag, normalizeTaxonomyTag, TAG_CATEGORIES } from "../shared/tag-taxonomy";
import { TK_TAG_TAXONOMY_VERSION } from "../shared/tag-taxonomy-version";

const cases: [string,string][] = [
  ["hakurei_reimu","identity.character"],["kirisame_marisa","identity.character"],
  ["flandre_scarlet","identity.character"],["touhou","identity.copyright"],
  ["plana_\\(blue_archive\\)","identity.character"],["dairi","identity.artist"],
  ["1girl","subject.count"],["2girls","subject.count"],["solo","subject.count"],
  ["brown_eyes","eyes.color"],["red_eyes","eyes.color"],["brown_hair","hair.color"],["black_hair","hair.color"],
  ["short hair","hair.length"],["long_hair","hair.length"],["very_long_hair","hair.length"],
  ["single_braid","hair.style"],["side_ponytail","hair.style"],["braided_hair","hair.style"],
  ["mob_cap","accessories.head"],["witch_hat","accessories.head"],
  ["wings","species.wings"],["crystal","object"],["red_mob_cap","accessories.head"],
  ["hair_bow","accessories.hair"],["hair_ornament","accessories.hair"],
  ["horn_hair_ornament","accessories.hair"],["fake_animal_ears","accessories.head"],
  ["cat_ears","species.ears"],["heart-shaped_pupils","eyes.pupils"],["slit_pupils","eyes.pupils"],
  ["eyeliner","eyes.detail"],["long_eyelashes","eyes.detail"],["one_eye_closed","expression"],
  ["holding_hat","pose"],["hand_in_hair","pose"],["looking_at_viewer","expression"],
  ["long_sleeves","apparel.sleeves"],["white_shirt","apparel.top"],
  ["maid_uniform","apparel.fullbody"],["black_skirt","apparel.bottom"],["thighhighs","apparel.legwear"],
  ["collarbone","body.features"],["white_background","background"],["full_body","composition.framing"],
  ["shadow","light"],["artist_name","meta.text"],["watermark","meta.text"],
  ["masterpiece","meta"],["zzzzz_random_future_unknown_tag_123","unknown"]
];
describe("TK Danbooru OC Taxonomy",()=>{
  it("has stable category IDs and data version",()=>{
    expect(TAG_CATEGORIES.length).toBe(65);
    expect(new Set(TAG_CATEGORIES.map(x=>x.id)).size).toBe(TAG_CATEGORIES.length);
    expect(TK_TAG_TAXONOMY_VERSION).toMatch(/^tk-danbooru-/);
  });
  it.each(cases)("classifies %s independently of donor role as %s",(tag,category)=>{
    expect(classifyTag(tag).category).toBe(category);
  });
  it("uses actual Toolkit official metadata for known identity/copyright/artist",()=>{
    expect(lookupToolkitTag("flandre scarlet")?.officialCategory).toBe(4);
    expect(lookupToolkitTag("touhou")?.officialCategory).toBe(3);
    expect(lookupToolkitTag("dairi")?.officialCategory).toBe(1);
    expect(lookupToolkitTag("red_eyes")?.officialCategory).toBe(0);
    expect(lookupToolkitTag("not_a_real_danbooru_entry_xyzq")).toBeUndefined();
    expect(classifyTag("not_a_real_danbooru_entry_xyzq").source).toBe("unknown");
  });
  it("handles escaping, spaces and weighted tag syntax without losing (series)",()=>{
    expect(normalizeTaxonomyTag("(plana_\\(blue_archive\\):1.15)")).toBe("plana_(blue_archive)");
    expect(classifyTag("(red eyes:1.2)").category).toEqual("eyes.color");
  });
  it("keeps hints contextual (a future character name is never globally reclassified)",()=>{
    const tag="zzzz_future_character_id";
    expect(classifyTag(tag,{characters:[tag]}).category).toBe("identity.character");
    expect(classifyTag(tag).category).toBe("unknown");
  });
  it("detects real Reimu/Flandre/Marisa donor ambiguity without conflating aliases",()=>{
    const mutuallyExclusive=(a:string,b:string)=>{
      const aa=classifyTag(a),bb=classifyTag(b);
      return aa.exclusiveSlot===bb.exclusiveSlot&&!!aa.exclusiveSlot&&aa.exclusiveValue!==bb.exclusiveValue;
    };
    expect(mutuallyExclusive("black_hair","brown_hair")).toBe(true);
    expect(mutuallyExclusive("brown_eyes","red_eyes")).toBe(true);
    expect(mutuallyExclusive("short_hair","long_hair")).toBe(true);
    expect(mutuallyExclusive("mob_cap","witch_hat")).toBe(true);
    expect(mutuallyExclusive("red_mob_cap","witch_hat")).toBe(true);
    expect(mutuallyExclusive("red_mob_cap","mob_cap")).toBe(false);
    expect(classifyTag("dark_blue_hair").exclusiveValue).toBe("blue");
    expect(mutuallyExclusive("grey_hair","silver_hair")).toBe(false);
    expect(mutuallyExclusive("blond_hair","blonde_hair")).toBe(false);
    expect(classifyTag("multicolored_hair").exclusiveSlot).toBeUndefined();
    expect(classifyTag("heterochromia").exclusiveSlot).toBeUndefined();
    expect(mutuallyExclusive("long_hair","side_ponytail")).toBe(false);
    expect(classifyTag("white_hat").exclusiveSlot).toBeUndefined();
    expect(mutuallyExclusive("red_dress","blue_dress")).toBe(true);
    expect(mutuallyExclusive("red_dress","blue_skirt")).toBe(false);
    expect(classifyTag("multicolored_dress").exclusiveSlot).toBeUndefined();
    expect(mutuallyExclusive("heart-shaped_pupils","diamond-shaped_pupils")).toBe(true);
    expect(mutuallyExclusive("heart-shaped_pupils","yellow_eyes")).toBe(false);
    expect(classifyTag("mismatched_pupils").exclusiveSlot).toBeUndefined();
    expect(classifyTag("green_dress").category).toBe("apparel.fullbody");
    expect(classifyTag("hair_tubes").category).toBe("accessories.hair");
  });
});
