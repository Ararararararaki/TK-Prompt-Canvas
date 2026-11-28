import { net, type Session } from "electron";
import type { HttpFetch } from "./http";

/** net.fetch rejects manual redirects. Use ClientRequest to expose the 3xx response. */
export function sessionFetch(session: Session): HttpFetch {
  return (url, init = {}) => {
    if (init.redirect !== "manual") return session.fetch(url, init);
    if (init.method && init.method !== "GET")
      return Promise.reject(Error("手动跳转请求只支持 GET"));
    return new Promise<Response>((resolve, reject) => {
      let settled = false,
        size = 0;
      const chunks: Buffer[] = [];
      const request = net.request({ url, session, redirect: "manual" });
      for (const [key, value] of new Headers(init.headers))
        request.setHeader(key, value);
      const abort = () => {
        request.abort();
        if (!settled) {
          settled = true;
          reject(Error("请求已取消或超时"));
        }
      };
      if (init.signal?.aborted) {
        abort();
        return;
      }
      init.signal?.addEventListener("abort", abort, { once: true });
      const cleanup = () => init.signal?.removeEventListener("abort", abort);
      request.on("redirect", (status, _method, location) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(new Response(null, { status, headers: { location } }));
        request.abort();
      });
      request.on("response", (response) => {
        response.on("data", (chunk) => {
          size += chunk.length;
          if (size > 16 * 1024 * 1024) {
            abort();
            return;
          }
          chunks.push(Buffer.from(chunk));
        });
        response.on("end", () => {
          if (settled) return;
          settled = true;
          cleanup();
          const headers = new Headers();
          for (const [key, value] of Object.entries(response.headers))
            if (value !== undefined)
              headers.set(key, Array.isArray(value) ? value.join(", ") : value);
          resolve(
            new Response(Buffer.concat(chunks), {
              status: response.statusCode,
              headers,
            }),
          );
        });
        response.on("error", (error) => {
          if (!settled) {
            settled = true;
            cleanup();
            reject(error);
          }
        });
      });
      request.on("error", (error) => {
        if (!settled) {
          settled = true;
          cleanup();
          reject(error);
        }
      });
      request.end();
    });
  };
}
