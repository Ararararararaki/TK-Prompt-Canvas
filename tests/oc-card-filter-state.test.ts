import { describe,expect,it } from "vitest";
import { isCardTagSelected, setCardTagCategories, toggleCardTag } from "../src/components/StageTagFilter";

describe("card filter controls",()=>{
  const red={tag:"red_eyes",category:"eyes.color",selectedByDefault:true};
  const yellow={tag:"yellow_eyes",category:"eyes.color",selectedByDefault:false};
  const hair={tag:"long_hair",category:"hair.length",selectedByDefault:true};
  const rows=[red,yellow,hair];
  it("keeps the explicit choice distinct from a default during OC merging",()=>{
    const off=toggleCardTag(red);
    expect(off?.excludeTags).toEqual(["red_eyes"]);
    expect(isCardTagSelected(red,off)).toBe(false);
    const on=toggleCardTag(red,off);
    expect(on?.includeTags).toEqual(["red_eyes"]);
    expect(isCardTagSelected(red,on)).toBe(true);
    expect(isCardTagSelected(yellow,on)).toBe(false);
  });
  it("chooses a category without broadening unrelated mixed defaults",()=>{
    const filter=setCardTagCategories(["hair.length"],false,rows);
    expect(isCardTagSelected(red,filter)).toBe(true);
    expect(isCardTagSelected(yellow,filter)).toBe(false);
    expect(isCardTagSelected(hair,filter)).toBe(false);
    const eye=setCardTagCategories(["eyes.color"],true,rows,filter);
    expect(isCardTagSelected(yellow,eye)).toBe(true);
    expect(isCardTagSelected({...red,tag:"blue_eyes",selectedByDefault:false},eye)).toBe(true);
    expect(isCardTagSelected(hair,eye)).toBe(false);
  });
  it("retains an explicit tag choice absent from the current model's results",()=>{
    const initial=toggleCardTag(yellow);
    const filter=setCardTagCategories(["hair.length"],false,[red,hair],initial);
    expect(filter.includeTags).toEqual(["yellow_eyes"]);
    expect(isCardTagSelected(yellow,filter)).toBe(true);
  });
});
