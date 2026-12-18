import type { AiConfig } from "./ai";

export function hasVisionReasoningControl(
  config: Pick<AiConfig, "transport" | "source" | "provider" | "model" | "url">,
) {
  if (
    config.transport === "bridge" ||
    (config.source === "dsh" && config.provider === "workbuddy")
  )
    return true;
  if (!/^deepseek-(?:v4(?:[.-]|$)|flash$)/i.test(config.model.trim()))
    return false;
  if (config.source === "dsh") return config.provider === "opencode-go";
  try {
    const url = new URL(config.url.trim());
    return (
      url.hostname === "api.deepseek.com" ||
      (url.hostname === "opencode.ai" &&
        ["/zen/go/v1", "/inference/go/openai/v1"].includes(
          url.pathname.replace(/\/+$/, ""),
        ))
    );
  } catch {
    return false;
  }
}
export function connectionSnapshot(config: AiConfig) {
  return {
    source: config.source,
    transport: config.transport,
    provider: config.provider,
    model: config.model.trim(),
    url: config.url,
    bridgeUrl: config.bridgeUrl,
    sessionHeader: config.sessionHeader,
    outputLimit: config.outputLimit,
    retryEmptyLength: config.retryEmptyLength,
    reasoningEffort: config.reasoningEffort,
  };
}

export function connectionCatalogKey(config: AiConfig) {
  const { source, transport, provider, url, bridgeUrl, sessionHeader } =
    connectionSnapshot(config);
  return JSON.stringify(
    source === "manual"
      ? [source, url, sessionHeader]
      : transport === "bridge"
        ? [source, transport, provider, bridgeUrl]
        : [source, transport, provider, sessionHeader],
  );
}
