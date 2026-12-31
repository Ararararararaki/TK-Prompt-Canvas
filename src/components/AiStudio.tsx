import { WdPerformance } from "./WdPerformance";
import { useEffect, useRef, useState } from "react";
import {
  Sparkles,
  ScanLine,
  FolderPlus,
  RefreshCw,
  LoaderCircle,
  Unplug,
  AlertTriangle,
} from "lucide-react";
import type {
  AiBridge,
  AiCatalog,
  AiConfig,
  AiConnectionTest,
  AiModel,
} from "../../shared/ai";
import { DEFAULT_AI_INSTRUCTION } from "../../shared/ai";
import { aiTargets } from "../../shared/ai-targets";
import { useAi } from "../core/ai";
import {
  connectionCatalogKey,
  connectionSnapshot,
  hasVisionReasoningControl,
} from "../../shared/ai-connection";
import AiSkillPicker from "./AiSkillPicker";
import GuidancePresets from "./GuidancePresets";
import { useStore } from "../core/store";
import { Dialog } from "./Controls";
export default function AiStudio({ onClose }: { onClose: () => void }) {
  const p = useStore((s) => s.project),
    selection = useStore((s) => s.selection);
  const config = useAi((s) => s.config);
  const setConfig = (value: AiConfig) => useAi.getState().patch(value);
  const [draft, setDraft] = useState<
    Partial<ReturnType<typeof connectionSnapshot>>
  >({});
  const connection = config ? { ...config, ...draft } : null;
  const catalogKey = connection ? connectionCatalogKey(connection) : "";
  const savedCatalog = useAi((state) => state.modelCatalogs[catalogKey]);
  const task = config?.instruction ?? DEFAULT_AI_INSTRUCTION;
  const setTask = (instruction: string) =>
    useAi.getState().patch({ instruction });
  const [models, setModels] = useState<AiModel[]>([]),
    [catalog, setCatalog] = useState<AiCatalog | null>(null),
    [kind, setKind] = useState<"wd14" | "vision">("wd14"),
    [scope, setScope] = useState("selection"),
    [key, setKey] = useState(""),
    [bridge, setBridge] = useState<AiBridge | null>(null),
    [bridgeModels, setBridgeModels] = useState<
      { id: string; name: string; reasoning?: string[] }[]
    >([]),
    [modelsLoading, setModelsLoading] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const requestVersion = useRef(0);
  const [detectedModels, setDetectedModels] = useState<AiConnectionTest | null>(
    null,
  );
  const [detecting, setDetecting] = useState(false);
  const [modelNotice, setModelNotice] = useState("");
  const [modelFilter, setModelFilter] = useState("");
  function invalidateModelCatalog() {
    requestVersion.current++;
    setDetectedModels(null);
    setDetecting(false);
    setModelNotice("");
    setModelFilter("");
  }
  function editConnection(patch: typeof draft) {
    const fields = [
      "source",
      "transport",
      "provider",
      "url",
      "bridgeUrl",
      "sessionHeader",
    ] as const;
    if (
      fields.some(
        (field) =>
          patch[field] !== undefined && patch[field] !== connection?.[field],
      )
    )
      invalidateModelCatalog();
    setDraft((current) => ({ ...current, ...patch }));
  }
  async function detectModels() {
    if (!connection || detecting) return;
    const version = ++requestVersion.current;
    setDetecting(true);
    setModelNotice("");
    try {
      const result = await window.desktop.aiTest(connection, key || undefined);
      if (requestVersion.current !== version) return;
      setDetectedModels(result);
      if (!key) useAi.getState().rememberModelCatalog(connection, result);
      setModelFilter("");
      setModelNotice(
        result.models.length
          ? "连接有效 · 读到 " +
              result.models.length +
              " 个模型，请从下拉框选择。"
          : "连接有效 · 服务未列出模型，可在高级设置手动填写。",
      );
    } catch (error) {
      if (requestVersion.current === version)
        setModelNotice(
          (error instanceof Error ? error.message : String(error)).replace(
            /^Error invoking remote method '[^']+': (?:Error: )?/,
            "",
          ),
        );
    } finally {
      if (requestVersion.current === version) setDetecting(false);
    }
  }
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setMessage("");
    try {
      await fn();
    } catch (e) {
      setMessage(String(e));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    void run(async () => {
      await useAi.getState().initialize();
      setModels(await window.desktop.aiModels());
      try {
        setCatalog(await window.desktop.aiCatalog());
      } catch (e) {
        setMessage("DSH 静态连接暂不可读，可使用手动 API。" + String(e));
      }
    });
  }, []);
  const bridged =
      connection?.source === "dsh" && connection.transport === "bridge",
    bridgeUrl = connection?.bridgeUrl ?? "",
    providerList = bridged
      ? (bridge?.providers ?? [])
      : (catalog?.providers ?? []),
    provider =
      connection?.source === "dsh" && !bridged
        ? catalog?.providers.find((v) => v.id === connection.provider)
        : undefined,
    selectedProvider = connection?.provider ?? "",
    knownModels = bridged ? bridgeModels : (provider?.models ?? []),
    efforts = bridged
      ? (bridgeModels.find((m) => m.id === connection?.model)?.reasoning ?? [])
      : provider?.id === "workbuddy"
        ? [
            "off",
            ...(provider.models.find((m) => m.id === connection?.model)
              ?.reasoning ?? []),
          ]
        : ["off", "low", "medium", "high"],
    effortLabels = {
      off: "关闭",
      low: "低",
      medium: "中",
      high: "高",
      max: "最高",
      xhigh: "超高",
    },
    modelNames = new Map(knownModels.map(({ id, name }) => [id, name])),
    refreshedModels = detectedModels ?? (!key ? savedCatalog : undefined),
    capabilities = new Map(
      refreshedModels?.capabilities?.map(({ id, vision }) => [id, vision]),
    ),
    availableModels =
      provider?.live && !detectedModels
        ? knownModels
        : refreshedModels
          ? [...new Set(refreshedModels.models)].map((id) => ({
              id,
              name: modelNames.get(id) ?? id,
            }))
          : knownModels,
    search = modelFilter.trim().toLowerCase(),
    shownModels = search
      ? availableModels.filter(
          ({ id, name }) =>
            id.toLowerCase().includes(search) ||
            name.toLowerCase().includes(search),
        )
      : availableModels,
    hasConnectionDraft =
      Object.entries(draft).some(
        ([name, value]) => config?.[name as keyof AiConfig] !== value,
      ) || !!key;
  useEffect(() => {
    setBridge(null);
    if (!bridged) return;
    let live = true;
    void window.desktop.aiBridgeStatus(bridgeUrl).then(
      (status) => {
        if (live) setBridge(status);
      },
      () => {
        if (live)
          setBridge({
            url: bridgeUrl,
            ok: false,
            providers: [],
            error: "桥接检测失败",
          });
      },
    );
    return () => {
      live = false;
    };
  }, [bridged, bridgeUrl]);
  useEffect(() => {
    setBridgeModels([]);
    setModelsLoading(false);
    if (!bridged || !bridge?.ok || !selectedProvider) return;
    let live = true;
    setModelsLoading(true);
    void window.desktop
      .aiBridgeModels(selectedProvider, bridgeUrl)
      .then((r) => {
        if (live) setBridgeModels(r.models);
      })
      .catch((e) => {
        if (live) setMessage(String(e));
      })
      .finally(() => {
        if (live) setModelsLoading(false);
      });
    return () => {
      live = false;
    };
  }, [bridged, bridge?.ok, selectedProvider, bridgeUrl]);
  const save = async (savedText?: string) => {
    if (!connection) return;
    const prevKey = config ? connectionCatalogKey(config) : "";
    const nextSnapshot = connectionSnapshot(connection);
    await useAi
      .getState()
      .save(
        connection.source === "manual" ? key || undefined : undefined,
        nextSnapshot,
      );
    setDraft({});
    setKey("");
    const nextKey = connectionCatalogKey(connection);
    const store = useStore.getState();
    const defaults = store.project.workspace.graphPromptDefaults;
    if (defaults?.model && prevKey && prevKey !== nextKey) {
      const supportedIds = new Set(availableModels.map((m) => m.id));
      if (!supportedIds.has(defaults.model)) {
        const nextDefaults = { ...defaults };
        delete nextDefaults.model;
        store.workspace({ graphPromptDefaults: nextDefaults });
        setMessage(
          `设置已保存，已自动将不兼容的默认节点模型「${defaults.model}」重置为跟随连接默认`,
        );
        return;
      }
    }
    if (savedText) setMessage(savedText);
  };
  return (
    <Dialog title="AI 描述助手" onClose={onClose}>
      <div className="ai-studio" data-testid="ai-studio">
        <aside className="ai-config">
          <div className="ai-mode">
            <button
              className={kind === "wd14" ? "active" : ""}
              onClick={() => setKind("wd14")}
            >
              <ScanLine size={16} />
              WD14 标签
            </button>
            <button
              className={kind === "vision" ? "active" : ""}
              onClick={() => {
                setKind("vision");
                if (config?.pipeline === "wd14-tags")
                  useAi.getState().patch({ pipeline: "wd14-layout" });
                if (scope === "library") setScope("canvas");
              }}
            >
              <Sparkles size={16} />
              视觉反推
            </button>
          </div>
          <h3>
            {kind === "wd14"
              ? "每个来源独立打标"
              : "结合来源、碎片与空间上下文"}
          </h3>
          <p className="hint">
            {kind === "wd14"
              ? "按来源与裁剪复用分析。初始标签直接显示在底栏。"
              : "每张来源先经过 WD14，再独立反推一次。原图、该来源的碎片联系表、裁切和已确认 Entity 一起发送。"}
          </p>
          {config && connection && (
            <>
              {kind === "wd14" ? (
                <>
                  <label>
                    打标模型 · WD14 / PixAI
                    <select
                      aria-label="WD14 模型"
                      value={config.wdModel}
                      onChange={(e) =>
                        setConfig({ ...config, wdModel: e.target.value })
                      }
                    >
                      <option value="">选择 ONNX + CSV</option>
                      {models.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} · {Math.round(m.bytes / 1024 / 1024)} MB
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    onClick={() =>
                      void run(async () => {
                        const c = await window.desktop.aiChooseModelDirectory();
                        if (c) {
                          setConfig(c);
                          setModels(await window.desktop.aiModels());
                        }
                      })
                    }
                  >
                    <FolderPlus size={14} />
                    添加模型目录
                  </button>
                  <label>
                    WD14 设备
                    <select aria-label="WD14 设备" value={config.wdDevice}
                      onChange={e=>setConfig({...config,wdDevice:e.target.value as AiConfig["wdDevice"]})}>
                      <option value="auto">自动（优先 GPU）</option>
                      <option value="cuda">GPU（CUDA）</option>
                      <option value="cpu">CPU</option>
                    </select>
                  </label>
                  <WdPerformance config={config} change={patch=>setConfig({...config,...patch})}/>
                  {/pixai[-_]tagger[-_]v1/i.test(config.wdModel) && <>
                    <small>PixAI 1.0 · 黑底 1008 px · 角色单独过滤，其他类别共用通用阈值</small>
                    <button type="button" onClick={()=>setConfig({...config,threshold:0.17,characterThreshold:0.27})}>采用 PixAI 阈值 0.17 / 0.27</button>
                  </>}
                  <div className="ai-thresholds">
                    <label>
                      通用阈值
                      <input
                        aria-label="WD14 通用阈值"
                        type="number"
                        min="0"
                        max="1"
                        step="0.01"
                        value={config.threshold}
                        onChange={(e) =>
                          setConfig({
                            ...config,
                            threshold: Number(e.target.value),
                          })
                        }
                      />
                    </label>
                    <label>
                      角色阈值
                      <input
                        aria-label="WD14 角色阈值"
                        type="number"
                        min="0"
                        max="1"
                        step="0.01"
                        value={config.characterThreshold}
                        onChange={(e) =>
                          setConfig({
                            ...config,
                            characterThreshold: Number(e.target.value),
                          })
                        }
                      />
                    </label>
                  </div>
                  <p className="hint">
                    自动优先 GPU，不可用时回落 CPU；GPU 共用模型会话，CPU 可并发。可取消与卸载。
                  </p>
                </>
              ) : (
                <>
                  <button
                    onClick={() => setKind("wd14")}
                    title="先选择初次打标使用的模型"
                  >
                    <ScanLine size={13} />
                    WD14 ·{" "}
                    {models.find((m) => m.id === config.wdModel)?.name ||
                      "请先配置模型"}
                  </button>
                  <label>
                    连接来源
                    <select
                      aria-label="LLM 连接来源"
                      value={connection.source}
                      onChange={(e) => {
                        const source = e.target.value as AiConfig["source"];
                        editConnection(
                          source === "manual"
                            ? { source, transport: "api" }
                            : { source },
                        );
                      }}
                    >
                      <option value="dsh">复用 DSH 静态连接</option>
                      <option value="manual">手动 OpenAI 兼容 API</option>
                    </select>
                  </label>
                  {connection.source === "dsh" ? (
                    <>
                      <label>
                        连接方式
                        <select
                          aria-label="LLM 连接方式"
                          data-testid="llm-transport"
                          value={connection.transport}
                          onChange={(e) =>
                            editConnection({
                              transport: e.target
                                .value as AiConfig["transport"],
                            })
                          }
                        >
                          <option value="api">OpenAI 兼容直连</option>
                          <option value="bridge">DSH Agent 桥接</option>
                        </select>
                      </label>
                      <label>
                        提供商
                        <select
                          aria-label="LLM 提供商"
                          value={selectedProvider}
                          onChange={(e) =>
                            editConnection({
                              provider: e.target.value,
                              model:
                                e.target.value === config.provider
                                  ? config.model
                                  : "",
                            })
                          }
                        >
                          <option value="">选择提供商</option>
                          {selectedProvider &&
                            !providerList.some(
                              (p) => p.id === selectedProvider,
                            ) && (
                              <option value={selectedProvider}>
                                {selectedProvider}
                              </option>
                            )}
                          {providerList.map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.id}
                            </option>
                          ))}
                        </select>
                      </label>
                      {selectedProvider === "workbuddy" && (
                        <small>
                          {bridged
                            ? "Agent 仅列出宿主登记的模型。更多模型及低思考请选直连。"
                            : provider?.live
                              ? "直连本机 WorkBuddy，按模型显示可用档位，实际以网关为准。"
                              : "未读取实时列表，显示静态配置。可检测连接刷新。"}
                        </small>
                      )}
                      {bridged && (
                        <div
                          className={
                            bridge?.ok ? "ai-bridge-status" : "ai-warning"
                          }
                          data-testid="bridge-status"
                          role={bridge?.ok ? "status" : "alert"}
                        >
                          {!bridge ? (
                            <span>正在检测 DSH 宿主桥接…</span>
                          ) : bridge.ok ? (
                            <span>
                              DSH 桥接就绪 · v{bridge.version} ·{" "}
                              {bridge.providers.length} 个提供商 ·{" "}
                              {bridge.agentReady
                                ? "Agent 临时会话"
                                : "临时 Agent 组件未加载"}
                            </span>
                          ) : (
                            <>
                              <AlertTriangle size={14} />
                              <span>
                                未检测到 DSH 宿主桥接（
                                {bridge.url}）：{bridge.error}
                              </span>
                            </>
                          )}
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      <label>
                        API Base URL
                        <input
                          aria-label="LLM API 地址"
                          placeholder="http://127.0.0.1:…/v1"
                          value={connection.url}
                          onChange={(e) =>
                            editConnection({ url: e.target.value })
                          }
                        />
                      </label>
                      <label>
                        API Key
                        <input
                          aria-label="LLM API Key"
                          type="password"
                          autoComplete="off"
                          placeholder="留空保留现有密钥"
                          value={key}
                          onChange={(e) => {
                            invalidateModelCatalog();
                            setKey(e.target.value);
                          }}
                        />
                      </label>
                    </>
                  )}

                  <div className="ai-connected-models">
                    <button
                      type="button"
                      disabled={
                        busy ||
                        detecting ||
                        (connection.source === "dsh" && !selectedProvider)
                      }
                      onClick={() => void detectModels()}
                    >
                      {detecting ? (
                        <LoaderCircle className="spin" size={14} />
                      ) : (
                        <RefreshCw size={14} />
                      )}
                      检测连接
                    </button>
                    {modelNotice && (
                      <div className="ai-model-notice" role="status">
                        {modelNotice}
                      </div>
                    )}
                    {availableModels.length > 12 && (
                      <input
                        type="search"
                        aria-label="搜索连接模型"
                        placeholder="搜索模型，如 Grok"
                        value={modelFilter}
                        onChange={(event) => setModelFilter(event.target.value)}
                      />
                    )}
                    <label>
                      模型
                      <select
                        aria-label="LLM 模型"
                        title="视觉反推需要支持图片输入的模型。未标注的模型由提供商决定。"
                        value={connection.model}
                        disabled={modelsLoading || detecting}
                        onChange={(event) =>
                          editConnection({ model: event.target.value })
                        }
                      >
                        <option value="">
                          {search && !shownModels.length
                            ? "没有匹配的模型"
                            : "选择模型"}
                        </option>
                        {connection.model &&
                          !shownModels.some(
                            ({ id }) => id === connection.model,
                          ) && (
                            <option value={connection.model}>
                              {modelNames.get(connection.model) ??
                                connection.model}
                            </option>
                          )}
                        {shownModels.map(({ id, name }) => (
                          <option key={id} value={id}>
                            {name}
                            {capabilities.get(id) === true
                              ? " · 支持图片"
                              : capabilities.get(id) === false
                                ? " · 文本"
                                : ""}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  {kind === "vision" && (
                    <p
                      className="ai-pipeline-note"
                      data-testid="vision-pipeline"
                    >
                      WD14 先生成初始标签（本机 ONNX 分类器）；看图的是同一个
                      LLM：图片＋WD14 角色名/标签一起进上下文，一次写出描述。
                      没有另外的看图模型。
                    </p>
                  )}
                  <label>
                    反推出词上限（Token）
                    <input type="number" min={1024} max={bridged ? 16384 : 65536}
                      aria-label="反推出词上限" value={(bridged ? Math.min(16384, connection.outputLimit) : connection.outputLimit) || ""}
                      onChange={e => editConnection({ outputLimit: Number(e.target.value) })}
                      onBlur={() => editConnection({ outputLimit: Math.max(1024, Math.min(bridged ? 16384 : 65536, Math.trunc(connection.outputLimit || 16384))) })} />
                  </label>
                  <small>思考可能占用输出额度。{bridged ? "桥接最多发送 16384，具体由宿主决定。" : "1024–65536，实际上限取决于模型。"}</small>
                  {!bridged && <label>
                    <input type="checkbox" checked={connection.retryEmptyLength}
                      onChange={e => editConnection({ retryEmptyLength: e.target.checked })} />
                    达到上限且正文为空时，翻倍重试一次（最高 65536，可能额外计费）
                  </label>}
                  {hasVisionReasoningControl(connection) && (
                    <label>
                      思考强度
                      <select
                        aria-label="LLM 思考强度"
                        value={
                          efforts.includes(connection.reasoningEffort)
                            ? connection.reasoningEffort
                            : "default"
                        }
                        onChange={(e) =>
                          editConnection({
                            reasoningEffort: e.target.value as
                              keyof typeof effortLabels | "default",
                          })
                        }
                      >
                        <option value="default">模型默认</option>
                        {Object.entries(effortLabels)
                          .filter(([id]) => efforts.includes(id))
                          .map(([id, label]) => (
                            <option key={id} value={id}>
                              {label}
                            </option>
                          ))}
                      </select>
                    </label>
                  )}
                  {!bridged && (
                    <details>
                      <summary>直连高级设置</summary>
                      <label>
                        API 会话标识
                        <select
                          aria-label="API 会话标识"
                          value={connection.sessionHeader}
                          onChange={(e) =>
                            editConnection({
                              sessionHeader: e.target
                                .value as AiConfig["sessionHeader"],
                            })
                          }
                        >
                          <option value="auto">自动识别</option>
                          <option value="none">不发送</option>
                          <option value="x-opencode-session">
                            x-opencode-session
                          </option>
                          <option value="x-session-id">x-session-id</option>
                        </select>
                      </label>
                      <label>
                        自定义模型 ID
                        <input
                          aria-label={
                            connection.source === "manual"
                              ? "手动 LLM 模型"
                              : "自定义模型 ID"
                          }
                          value={connection.model}
                          onChange={(event) =>
                            editConnection({ model: event.target.value })
                          }
                        />
                      </label>
                    </details>
                  )}
                  <label>
                    本次指导
                    <textarea
                      aria-label="视觉反推指导"
                      rows={4}
                      value={task}
                      onChange={(e) => setTask(e.target.value)}
                    />
                  </label>
                  <GuidancePresets field="instruction" />
                  <AiSkillPicker />
                  <p className="hint">
                    每个来源最多 64 个对象，共 200 张来源。WD14
                    与反推均按来源处理；不发送整个画布合成图。
                  </p>
                </>
              )}
              <label>
                处理范围
                <select
                  aria-label="AI 处理范围"
                  value={scope}
                  onChange={(e) => setScope(e.target.value)}
                >
                  <option value="selection">当前选择的图片对象</option>
                  <option value="canvas">整个画布上的图片</option>
                  {kind === "wd14" && (
                    <option value="library">
                      资源库全部来源（最多 500 张）
                    </option>
                  )}
                </select>
              </label>
              <div className="ai-thresholds">
                <label>
                  WD14 并发 / 批量
                  <select
                    aria-label="WD14 并发"
                    value={config.wdConcurrency}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        wdConcurrency: Number(e.target.value),
                      })
                    }
                  >
                    {[1, 2, 3, 4].map((n) => (
                      <option key={n} value={n}>
                        {n} 路
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  LLM 并发
                  <select
                    aria-label="LLM 并发"
                    value={config.llmConcurrency}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        llmConcurrency: Number(e.target.value),
                      })
                    }
                  >
                    {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                      <option key={n} value={n}>
                        {n} 路
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="ai-actions">
                <button
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await save("设置已保存");
                    })
                  }
                >
                  保存设置
                </button>
                <button
                  className="primary"
                  disabled={
                    busy ||
                    modelsLoading ||
                    (kind === "vision" &&
                      (!connection.model.trim() ||
                        (connection.source === "dsh" && !selectedProvider))) ||
                    (!selection.length && scope === "selection")
                  }
                  onClick={() =>
                    void run(async () => {
                      if (kind === "vision") await save();
                      const s = useStore.getState();
                      await useAi
                        .getState()
                        .start(
                          kind,
                          scope === "library" && kind === "wd14"
                            ? []
                            : scope === "canvas"
                              ? aiTargets(s.project, [], "canvas").nodes.map(
                                  (n) => n.id,
                                )
                              : s.selection,
                          task,
                          {
                            pipeline:
                              kind === "wd14"
                                ? "wd14-tags"
                                : useAi.getState().config?.pipeline,
                            discoverRegions: false,
                            replacements: {},
                          },
                        );
                    })
                  }
                >
                  {busy ? (
                    <LoaderCircle className="spin" size={14} />
                  ) : (
                    <Sparkles size={14} />
                  )}
                  {kind === "vision" && hasConnectionDraft ? "保存设置并" : ""}
                  开始{kind === "wd14" ? "打标" : "视觉反推"}
                </button>
              </div>
            </>
          )}
          <button
            className="ai-unload"
            onClick={() =>
              void run(async () => {
                await window.desktop.aiUnload();
                setMessage(
                  "推理服务已停止，模型内存已释放；未完成任务不会重发。",
                );
              })
            }
          >
            <Unplug size={14} />
            卸载模型与连接
          </button>
          {message && (
            <div className="ai-message" role="status">
              {message}
            </div>
          )}
        </aside>
      </div>
    </Dialog>
  );
}
