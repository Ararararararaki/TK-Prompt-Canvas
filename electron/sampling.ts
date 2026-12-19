import type { SamplingFrame } from "../shared/workflows";

// ComfyUI binary event 4 contains a JSON envelope before the JPEG/PNG.
// Never display untagged previews: the server can also broadcast other jobs.
export function samplingEvent(
  prev: SamplingFrame,
  prompt: string,
  data: string | ArrayBuffer,
): SamplingFrame {
  try {
    if (typeof data === "string") {
      const { type, data: d } = JSON.parse(data);
      if (
        type !== "progress" ||
        d?.prompt_id !== prompt ||
        ![3, 106].includes(Number(d.node)) ||
        !Number.isSafeInteger(d.value) ||
        !Number.isSafeInteger(d.max) ||
        d.max < 1 ||
        d.value < 0 ||
        d.value > d.max
      )
        return prev;
      return {
        ...(prev.node === String(d.node) ? prev : {}),
        node: String(d.node),
        step: d.value,
        total: d.max,
      };
    }
    const buf = Buffer.from(data);
    if (
      buf.length < 12 ||
      buf.length > 4 * 1024 * 1024 ||
      buf.readUInt32BE(0) !== 4
    )
      return prev;
    const end = 8 + buf.readUInt32BE(4);
    if (end > 65544 || end + 3 >= buf.length) return prev;
    const meta = JSON.parse(buf.toString("utf8", 8, end));
    const node = String(meta.node_id);
    if (meta.prompt_id !== prompt || !["3", "106"].includes(node)) return prev;
    const bytes = buf.subarray(end);
    const kind =
      bytes.readUInt16BE(0) === 0xffd8
        ? "jpeg"
        : bytes.readUInt32BE(0) === 0x89504e47
          ? "png"
          : null;
    if (!kind) return prev;
    return {
      ...(prev.node === node ? prev : {}),
      node,
      image: "data:image/" + kind + ";base64," + bytes.toString("base64"),
    };
  } catch {
    return prev;
  }
}

export class SamplingStream {
  frame: SamplingFrame = {};
  private socket?: WebSocket;
  private next = 0;
  private timer?: ReturnType<typeof setTimeout>;
  constructor(
    private url: string,
    private id: string,
    private prompt: string,
    private expire: () => void,
  ) {}
  read() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.socket?.close();
      this.expire();
    }, 6000);
    if (!this.socket && Date.now() >= this.next) {
      this.next = Date.now() + 3500;
      const url = new URL(this.url + "/ws");
      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      url.searchParams.set("clientId", "tk-canvas-" + this.id);
      const socket = (this.socket = new WebSocket(url));
      socket.binaryType = "arraybuffer";
      socket.onopen = () =>
        socket.send(
          JSON.stringify({
            type: "feature_flags",
            data: { supports_preview_metadata: true },
          }),
        );
      socket.onmessage = (e) => {
        this.frame = samplingEvent(this.frame, this.prompt, e.data);
      };
      socket.onclose = () => {
        this.socket = undefined;
        this.frame = { offline: true };
      };
      socket.onerror = () => {
        this.frame = { offline: true };
      };
    }
    return this.frame;
  }
}
