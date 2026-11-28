/**
 * 模型返回的 JSON 很少恰好合法：前后会有说明文字、代码围栏，输出被 max_tokens
 * 截断时会停在半句话上。旧做法是整份来源直接判失败 —— 用户重试很多次也拿不到东西。
 * 这里把「尽量救回来」放在第一位：能救多少救多少，救不动才返回 null。
 */

const CLOSE: Record<string, string> = { "{": "}", "[": "]" };

function stripFence(text: string) {
  return text
    .trim()
    .replace(/^```(?:json|JSON)?\s*/u, "")
    .replace(/```\s*$/u, "");
}

function stripTrailingCommas(text: string) {
  return text.replace(/,\s*(?=[}\]])/gu, "");
}

function variants(candidate: string) {
  const normalized = candidate.replace(/[\u201c\u201d]/gu, '"');
  return [
    candidate,
    stripTrailingCommas(candidate),
    stripTrailingCommas(normalized),
  ];
}

/**
 * 修一段不完整的 JSON：
 * 1. 先找到「括号完全闭合」的最后一个位置 —— 那之前的文本一定是完整的；
 * 2. 若后面还有半截对象（被 max_tokens 截断），丢掉它；
 * 3. 字符串停在半句上时补一个引号；
 * 4. 把没闭合的括号按栈序补齐。
 * 已经完整且结尾就在末尾时返回 null，表示不需要修。
 */
function repairJson(text: string) {
  const stack: string[] = [];
  let inString = false;
  let escaped = false;
  let lastClosed = -1;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{" || ch === "[") stack.push(ch);
    else if (ch === "}" || ch === "]") {
      stack.pop();
      // 任意深度的闭合都算「到这里为止是完整的」：截断点就取最后一个。
      lastClosed = i;
    }
  }
  const complete = !stack.length && !inString;
  if (complete && lastClosed === text.length - 1) return null;

  const head = lastClosed >= 0 ? text.slice(0, lastClosed + 1) : text;
  const open: string[] = [];
  let str = false;
  let esc = false;
  for (let i = 0; i < head.length; i++) {
    const ch = head[i];
    if (str) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') str = false;
      continue;
    }
    if (ch === '"') str = true;
    else if (ch === "{" || ch === "[") open.push(ch);
    else if (ch === "}" || ch === "]") open.pop();
  }
  const tail = open
    .reverse()
    .map((ch) => CLOSE[ch] ?? "")
    .join("");
  return head + (str ? '"' : "") + tail;
}

export function salvageJson(
  text: string,
): { value: unknown; issues: string[] } | null {
  const issues: string[] = [];
  let body = stripFence(text);
  if (!body) return null;
  const first = body.search(/[[{]/u);
  if (first < 0) return null;
  if (first > 0) {
    issues.push("JSON 前面有说明文字，已跳过");
    body = body.slice(first);
  }
  // 先按原样试，避免把本来就合法的输出记成「修正过」。
  for (const variant of variants(body))
    try {
      return { value: JSON.parse(variant), issues };
    } catch {
      /* 试下一个变体 */
    }
  const repaired = repairJson(body);
  if (repaired)
    for (const variant of variants(repaired))
      try {
        return {
          value: JSON.parse(variant),
          issues: [...issues, "JSON 不完整，已补全或截到最后一个完整对象"],
        };
      } catch {
        /* 试下一个变体 */
      }
  return null;
}

/** 模型完全没按 JSON 回答时，把正文当成唯一目标的描述——总比什么都没有强。 */
export function plainTextReply(text: string) {
  const body = stripFence(text)
    .replace(/^[\s\S]*?(?=\S)/u, "")
    .replace(/```[\s\S]*/u, "")
    .replace(/\s+/gu, " ")
    .trim();
  return body.length >= 8 ? body : "";
}

/** Recover one unambiguous caption when later fields corrupt a single-object reply. */
export function singleDescriptionReply(text: string) {
  if (!/"items"\s*:/u.test(text)) return plainTextReply(text);
  const matches = [
    ...text.matchAll(/(?:^|[{\s,])"description"\s*:\s*("(?:[^"\\]|\\.)*")/gu),
  ];
  if (matches.length !== 1) return "";
  try {
    return plainTextReply(JSON.parse(matches[0][1]));
  } catch {
    return "";
  }
}
