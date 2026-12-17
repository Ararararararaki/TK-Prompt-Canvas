import { expect, test } from "vitest";
import { version } from "../package.json";
import log from "../CHANGELOG.md?raw";

test("更新日志首项对应当前版本，且所有条目能在软件内分类显示", () => {
  const entries = log.split(/^## /m).slice(1);
  expect(entries[0]).toMatch(
    new RegExp("^v" + version.replaceAll(".", "\\.") + " · "),
  );
  const tags = new Set<string>();
  for (const entry of entries) {
    const [heading, ...changes] = entry.trim().split(/^- /m);
    const tag = heading.split(" · ")[0].trim();
    expect(tags.has(tag)).toBe(false);
    tags.add(tag);
    expect(changes.length).toBeGreaterThan(0);
    for (const change of changes)
      expect(change).toMatch(/^(新增|改进|修复|使用提示)：.+/);
  }
});
