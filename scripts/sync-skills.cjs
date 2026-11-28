/**
 * 从锁定的 OpenMOSS 官方文件及本机参考规则生成模型输入。仅上游可核验的文件标为官方。
 *
 * 为什么生成而不是手写：指导词与打标规则必须是 skill 原文，不能由我们转述或臆造。
 * 生成物里带每条来源的 sha256 与相对路径，skill 一改，重新同步就能看到差异。
 *
 *   node scripts/sync-skills.cjs            # 生成
 *   node scripts/sync-skills.cjs --check    # 只校验生成物是否与当前 skill 一致
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const SPECS = [
  {
    id: "moss-image-prompt-enhancer",
    file: "SKILL.md",
    title: "MOSS-Image Prompt Enhancer",
    vendor: true,
  },
  {
    id: "moss-layout-reference",
    file: "references/layout.md",
    title: "MOSS-Image · Layout specification",
    vendor: true,
  },
  {
    id: "moss-style-lora-caption",
    file: "SKILL.md",
    title: "MOSS style LoRA caption",
    // 该 skill 未附带许可证文件：只引用首段原文并注明出处，不整篇复制。
    quota: 760,
    license: "未声明；仅引用首段，完整规则见本机 skill",
  },
  {
    id: "anima-tagger",
    file: "SKILL.md",
    title: "anima-tagger",
  },
  {
    id: "anima-tagger-format",
    file: "references/格式规范.md",
    title: "anima-tagger · 格式规范",
  },
  {
    id: "moss-comic-director",
    file: "SKILL.md",
    title: "MOSS comic director",
  },
  {
    id: "comic-production",
    file: "SKILL.md",
    title: "comic-production",
  },
];

const root = path.join(__dirname, ".."),
  skillsRoot = path.join(
    process.env.DSH_HOME || path.join(process.env.USERPROFILE || "", ".dsh"),
    "skills",
  ),
  outFile = path.join(root, "shared/ai-skill-sources.generated.ts");
const upstream = JSON.parse(
  fs.readFileSync(
    path.join(root, "skills/moss-image-prompt-enhancer/upstream.json"),
    "utf8",
  ),
);

function frontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!m) return { meta: {}, body: text };
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([a-zA-Z_-]+):\s*(.*)$/.exec(line);
    if (kv) meta[kv[1]] = kv[2].trim();
  }
  return { meta, body: text.slice(m[0].length) };
}

/** 按 `## ` 切分，二级标题连同其下的 `### ` 子节整体作为一个 section。 */
function sections(body) {
  const lines = body.split(/\r?\n/),
    out = [],
    intro = [];
  let heading = null,
    buf = [];
  const flush = () => {
    if (heading === null) return;
    const text = buf.join("\n").trim();
    if (text) out.push({ heading, body: text });
  };
  for (const line of lines) {
    const h2 = /^##\s+(.+?)\s*$/.exec(line);
    if (h2) {
      flush();
      heading = h2[1];
      buf = [];
      continue;
    }
    if (heading === null) intro.push(line);
    else buf.push(line);
  }
  flush();
  const lead = intro.join("\n").trim();
  if (lead) out.unshift({ heading: "", body: lead });
  return out;
}

const quote = (value) => JSON.stringify(value);

function build() {
  const sources = {},
    missing = [];
  for (const spec of SPECS) {
    const file = spec.vendor
        ? path.join(root, "skills/moss-image-prompt-enhancer", spec.file)
        : path.join(skillsRoot, spec.id.split("/")[0], spec.file),
      real =
        spec.id === "anima-tagger-format"
          ? path.join(skillsRoot, "anima-tagger", spec.file)
          : file;
    if (!fs.existsSync(real)) {
      missing.push(real);
      continue;
    }
    const full = fs.readFileSync(real, "utf8"),
      raw = spec.quota ? full.slice(0, spec.quota) : full,
      { meta, body } = frontmatter(raw),
      sha256 = crypto.createHash("sha256").update(full).digest("hex");
    if (spec.vendor && upstream.files[spec.file] !== sha256)
      throw Error(`Official source hash mismatch: ${real}`);
    sources[spec.id] = {
      title: spec.title,
      description: meta.description || "",
      origin: spec.vendor
        ? `skills/moss-image-prompt-enhancer/${spec.file}`
        : `~/.dsh/skills/${spec.id === "anima-tagger-format" ? "anima-tagger/" + spec.file : spec.id + "/" + spec.file}`,
      official: !!spec.vendor,
      revision: spec.vendor ? upstream.revision : "",
      upstream: spec.vendor
        ? `${upstream.repository}/blob/${upstream.revision}/skills/moss-image-prompt-enhancer/${spec.file}`
        : "",
      sha256,
      bytes: Buffer.byteLength(full),
      license: spec.vendor
        ? "Apache-2.0"
        : spec.license || "本机参考规则；未核验上游许可证，不标为官方",
      truncated: Boolean(spec.quota),
      text: raw,
      sections: sections(body),
    };
  }
  const lines = [
    "// 由 scripts/sync-skills.cjs 生成：OpenMOSS 官方原文 + 明确区分的本机参考规则。",
    "// 规则文本来自 skill 原文；改规则请改 skill 后重新运行 npm run sync:skills。",
    "",
    "export type SkillSection = { heading: string; body: string };",
    "export type SkillSource = {",
    "  title: string;",
    "  description: string;",
    "  origin: string;",
    "  official: boolean;",
    "  revision: string;",
    "  upstream: string;",
    "  sha256: string;",
    "  bytes: number;",
    "  license: string;",
    "  truncated: boolean;",
    "  text: string;",
    "  sections: SkillSection[];",
    "};",
    "",
    "export const SKILL_SOURCES = {",
  ];
  for (const [id, src] of Object.entries(sources)) {
    lines.push(`  ${quote(id)}: {`);
    lines.push(`    title: ${quote(src.title)},`);
    lines.push(`    description: ${quote(src.description)},`);
    lines.push(`    origin: ${quote(src.origin)},`);
    lines.push(`    official: ${src.official},`);
    lines.push(`    revision: ${quote(src.revision)},`);
    lines.push(`    upstream: ${quote(src.upstream)},`);
    lines.push(`    sha256: ${quote(src.sha256)},`);
    lines.push(`    bytes: ${src.bytes},`);
    lines.push(`    license: ${quote(src.license)},`);
    lines.push(`    truncated: ${src.truncated},`);
    lines.push(`    text: ${quote(src.text)},`);
    lines.push("    sections: [");
    for (const s of src.sections)
      lines.push(
        `      { heading: ${quote(s.heading)}, body: ${quote(s.body)} },`,
      );
    lines.push("    ],");
    lines.push("  },");
  }
  lines.push("} as const satisfies Record<string, SkillSource>;");
  lines.push("");
  lines.push("export type SkillSourceId = keyof typeof SKILL_SOURCES;");
  lines.push("export const skillSource = (id: SkillSourceId): SkillSource =>");
  lines.push("  SKILL_SOURCES[id];");
  lines.push("");
  lines.push(
    "/** 取某个二级标题下的原文；找不到返回空串，由调用方决定是否算错。 */",
  );
  lines.push(
    "export const skillSection = (id: SkillSourceId, heading: string) =>",
  );
  lines.push(
    "  SKILL_SOURCES[id].sections.find((s) => s.heading === heading)?.body ??",
  );
  lines.push('  "";');
  lines.push("");
  lines.push(
    "/** 拼接多个标题原文，供 prompt 直接引用；空标题取文档开头那一段。 */",
  );
  lines.push(
    "export const skillExcerpt = (id: SkillSourceId, headings: string[]) =>",
  );
  lines.push("  headings");
  lines.push("    .map((h) => {");
  lines.push("      const body = skillSection(id, h);");
  lines.push('      return body ? `### ${h}\\n${body}` : "";');
  lines.push("    })");
  lines.push("    .filter(Boolean)");
  lines.push('    .join("\\n\\n");');
  lines.push("");
  return { text: lines.join("\n"), missing, sources };
}

const { text, missing, sources } = build();
if (missing.length)
  console.warn(
    "未找到这些 skill 文件，生成物将缺少对应规则：\n  " + missing.join("\n  "),
  );
if (Object.keys(sources).length === 0)
  throw new Error(
    "没有读到任何 skill 文件；请确认 DSH_HOME 或 ~/.dsh/skills 存在",
  );

if (process.argv.includes("--check")) {
  const current = fs.existsSync(outFile)
    ? fs.readFileSync(outFile, "utf8")
    : "";
  if (current !== text) {
    console.error("skill 原文与生成物不一致：请运行 npm run sync:skills");
    process.exitCode = 1;
  } else console.log("skill 生成物与当前 skill 一致");
} else {
  fs.writeFileSync(outFile, text, "utf8");
  const summary = Object.entries(sources).map(
    ([id, s]) =>
      `${id} (${s.sections.length} 节, ${s.bytes}B, ${s.sha256.slice(0, 12)})`,
  );
  console.log(
    `已生成 ${path.relative(root, outFile)}\n  ` + summary.join("\n  "),
  );
}
