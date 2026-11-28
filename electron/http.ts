export type HttpFetch = (url: string, init?: RequestInit) => Promise<Response>;
export async function responseBytes(
  response: Response,
  limit = 16 * 1024 * 1024,
) {
  if (!response.ok) throw Error(`HTTP ${response.status}`);
  if (Number(response.headers.get("content-length")) > limit)
    throw Error("响应超过大小限制");
  const reader = response.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) throw Error("响应超过大小限制");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return Buffer.concat(chunks);
}
export async function requestJson(
  fetcher: HttpFetch,
  url: string,
  init: RequestInit = {},
  timeout = 20000,
) {
  const controller = new AbortController(),
    timer = setTimeout(() => controller.abort(), timeout);
  try {
    const body = (
      await responseBytes(
        await fetcher(url, {
          ...init,
          signal: controller.signal,
          redirect: "error",
        }),
      )
    ).toString("utf8");
    return body.trim() ? JSON.parse(body) : {};
  } finally {
    clearTimeout(timer);
  }
}
export function localComfyUrl(raw: string) {
  const u = new URL(raw);
  if (
    u.protocol !== "http:" ||
    !["127.0.0.1", "localhost", "[::1]"].includes(u.hostname) ||
    u.username ||
    u.password ||
    u.search ||
    u.hash ||
    u.pathname !== "/"
  )
    throw Error(
      "第一版请使用本机 ComfyUI HTTP 地址，例如 http://127.0.0.1:8188",
    );
  return u.origin;
}
