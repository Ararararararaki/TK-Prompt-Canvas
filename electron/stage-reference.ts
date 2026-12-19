import { open } from "node:fs/promises";
import { graphSchema } from "../shared/workflows";

// ComfyUI writes the actual executed API graph in the PNG prompt text chunk.
// Never read the pixel payload or fall back to the frontend's widget defaults.
export async function pngStageGraph(file: string) {
  const f = await open(file, "r");
  try {
    const read = async (offset: number, size: number) => {
      const b = Buffer.alloc(size);
      if ((await f.read(b, 0, size, offset)).bytesRead !== size)
        throw Error("PNG 数据不完整");
      return b;
    };
    if ((await read(0, 8)).toString("hex") !== "89504e470d0a1a0a")
      throw Error("请选用保留参数的 ComfyUI 原始 PNG");
    let offset = 8;
    const size = (await f.stat()).size;
    for (let i = 0; i < 4096 && offset + 12 <= size; i++) {
      const h = await read(offset, 8),
        len = h.readUInt32BE(),
        kind = h.toString("ascii", 4);
      if (offset + 12 + len > size) throw Error("PNG 块已损坏");
      if (kind === "IEND") break;
      if (
        (kind === "tEXt" || kind === "iTXt") &&
        len >= 7 &&
        (await read(offset + 8, 7)).toString() === "prompt\0"
      ) {
        if (len > 16 * 1024 * 1024) throw Error("PNG 工作流超过 16MB");
        const bytes = await read(offset + 8, len);
        let start = 7;
        if (kind === "iTXt") {
          if (bytes[7] !== 0) throw Error("不支持压缩的工作流元数据");
          start = 9;
          for (let j = 0; j < 2; j++) {
            start = bytes.indexOf(0, start) + 1;
            if (!start) throw Error("PNG 文本损坏");
          }
        }
        try {
          return graphSchema.parse(JSON.parse(bytes.toString("utf8", start)));
        } catch {
          throw Error("图片中的 ComfyUI 执行参数无法解析");
        }
      }
      offset += 12 + len;
    }
    throw Error("没有找到执行参数，请选择 ComfyUI 原始 PNG 或从出图历史读取");
  } finally {
    await f.close();
  }
}
