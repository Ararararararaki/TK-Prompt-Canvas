import { test, expect } from "vitest";
import {
  salvageJson,
  plainTextReply,
  singleDescriptionReply,
} from "../shared/json-salvage";

test("单对象回复后续 JSON 字段损坏时，只恢复完整描述", () => {
  const invalid =
    '{"items":[{"description":"A red circle beside a blue square.", "rejectedTags":[{"reason":"unrelated" animate="false"}]}]}';
  expect(salvageJson(invalid)).toBeNull();
  expect(singleDescriptionReply(invalid)).toBe(
    "A red circle beside a blue square.",
  );
  expect(
    singleDescriptionReply(
      '{"items":[{"description":"One orange lantern."},{"description":"One blue lantern."}]}',
    ),
  ).toBe("");
});

test("干净 JSON 直接解析，并且不带任何修正记录", () => {
  const value = salvageJson('{"a":1,"b":[2,3]}');
  expect(value?.value).toEqual({ a: 1, b: [2, 3] });
  expect(value?.issues).toEqual([]);
});

test("代码围栏与前后说明文字都能剥掉", () => {
  const value = salvageJson(
    '这是结果：\n```json\n{"items":[{"nodeId":"n1","description":"a chair"}]}\n```\n希望有帮助',
  );
  expect(value?.value).toEqual({
    items: [{ nodeId: "n1", description: "a chair" }],
  });
  expect(value?.issues.join()).toMatch(/说明|围栏/);
});

test("被 max_tokens 截断的 JSON 会截到最后一个完整对象并补齐括号", () => {
  const truncated =
    '{"summary":{"caption":"a room"},"items":[{"nodeId":"n1","description":"a chair"},{"nodeId":"n2","descr';
  const value = salvageJson(truncated);
  expect(value).not.toBeNull();
  const items = (value!.value as { items: unknown[] }).items;
  expect(items).toHaveLength(1);
  expect(value!.issues.join()).toMatch(/不完整/);
});

test("尾随逗号与智能引号不会让整份输出作废", () => {
  const value = salvageJson('{"a":"x\u201cquoted\u201d","b":1,}');
  expect(value?.value).toEqual({ a: "x“quoted”", b: 1 });
});

test("完全没有 JSON 时才返回 null（交给纯文本兜底）", () => {
  expect(
    salvageJson("a chair by the window, nothing structured here"),
  ).toBeNull();
  expect(salvageJson("")).toBeNull();
});

test("纯文本兜底把正文当描述，而不是丢掉", () => {
  expect(plainTextReply("  A wooden chair by the window.  ")).toBe(
    "A wooden chair by the window.",
  );
  expect(plainTextReply("```\n```")).toBe("");
});
