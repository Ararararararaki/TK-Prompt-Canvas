import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import {
  SCHEMA_VERSION,
  projectSchema,
  decodeProject,
  type Project,
} from "../shared/model";
const supported = (version: number) =>
  Number.isInteger(version) && version >= 1 && version <= SCHEMA_VERSION;

export function readProject(file: string): Project {
  if (fs.statSync(file).size > 512 * 1024 * 1024)
    throw Error("项目物理文件超过 512MB，请检查文件来源");
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const version = (
      db.prepare("PRAGMA user_version").get() as { user_version: number }
    ).user_version;
    if (!supported(version))
      throw Error("项目版本不受支持，请使用匹配版本的应用");
    for (const row of db
      .prepare("SELECT document FROM revisions ORDER BY id DESC LIMIT 20")
      .iterate()) {
      try {
        if (Buffer.byteLength(String(row.document), "utf8") > 64 * 1024 * 1024)
          continue;
        return decodeProject(JSON.parse(String(row.document)));
      } catch {
        /* Try an earlier complete revision. Never write during reading. */
      }
    }
    throw Error("项目中没有可恢复的版本");
  } finally {
    db.close();
  }
}
export function writeProject(file: string, input: Project) {
  const project = projectSchema.parse(input);
  const document = JSON.stringify(project);
  if (Buffer.byteLength(document, "utf8") > 64 * 1024 * 1024)
    throw Error("当前场景 JSON 超过 64MB；未覆盖项目，请拆分场景后保存");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const existed = fs.existsSync(file);
  if (existed) {
    const previous = new DatabaseSync(file, { readOnly: true });
    let version: number;
    try {
      version = (
        previous.prepare("PRAGMA user_version").get() as {
          user_version: number;
        }
      ).user_version;
    } finally {
      previous.close();
    }
    if (!supported(version)) throw Error("不能覆盖未知数据库");
    if (version < SCHEMA_VERSION) {
      // A complete, independently readable copy survives the version upgrade.
      readProject(file);
      const backup = file + `.before-v${SCHEMA_VERSION}-${Date.now()}.bak`;
      fs.copyFileSync(file, backup, fs.constants.COPYFILE_EXCL);
      if (!fs.readFileSync(file).equals(fs.readFileSync(backup)))
        throw Error("升级备份校验失败");
      if(version<7) fs.copyFileSync(backup,file+".before-v7-"+Date.now()+".bak",fs.constants.COPYFILE_EXCL);
    }
  }
  const db = new DatabaseSync(file);
  try {
    if (existed) {
      const version = (
        db.prepare("PRAGMA user_version").get() as { user_version: number }
      ).user_version;
      if (!supported(version)) throw Error("不能覆盖未知数据库");
    }
    db.exec(
      "PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS revisions(id INTEGER PRIMARY KEY, saved_at TEXT NOT NULL, document TEXT NOT NULL);",
    );
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare("INSERT INTO revisions(saved_at,document) VALUES(?,?)").run(
        new Date().toISOString(),
        document,
      );
      // Catalog-only imports should not multiply into an unreadable project file.
      // Keep the latest state, and as many of the previous 19 as fit 32 MiB.
      let bytes = 0;
      const keep: number[] = [];
      for (const row of db
        .prepare(
          "SELECT id,length(CAST(document AS BLOB)) AS bytes FROM revisions ORDER BY id DESC LIMIT 20",
        )
        .iterate()) {
        const size = Number(row.bytes);
        if (keep.length && bytes + size > 32 * 1024 * 1024) break;
        keep.push(Number(row.id));
        bytes += size;
      }
      db.prepare(
        `DELETE FROM revisions WHERE id NOT IN (${keep.map(() => "?").join(",")})`,
      ).run(...keep);
      db.exec(`PRAGMA user_version=${SCHEMA_VERSION}; COMMIT`);
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
    const free = Number(
        db.prepare("PRAGMA freelist_count").get()?.freelist_count || 0,
      ),
      page = Number(db.prepare("PRAGMA page_size").get()?.page_size || 4096);
    if (
      free * page > 32 * 1024 * 1024 ||
      fs.statSync(file).size > 112 * 1024 * 1024
    )
      db.exec("VACUUM");
  } finally {
    db.close();
  }
}
