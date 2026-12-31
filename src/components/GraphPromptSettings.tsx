import { WdPerformance } from "./WdPerformance";
import { useEffect, useState } from "react";
import { BookOpen, RefreshCw } from "lucide-react";
import type { AiConfig } from "../../shared/ai";
import {
  GRAPH_SKILLS,
  graphSkillFormatOf,
  type GraphSkillCatalogEntry,
  type GraphPromptOptions,
} from "../../shared/graph-prompt-options";
import { connectionCatalogKey } from "../../shared/ai-connection";
import { useAi } from "../core/ai";
import { rememberGraphSkill } from "../core/graph-prompt-prefs";
import { useStore } from "../core/store";
import GraphResolution from "./GraphResolution";

const message = (error: unknown) =>
  String(error).replace(
    /^Error(?:: Error invoking remote method '[^']+')?: (?:Error: )?/,
    "",
  );

function GraphModelPicker({
  config,
  model,
  onChange,
  onConnectionSettings,
}: {
  config: AiConfig;
  model: string | undefined;
  onChange: (model: string | undefined) => void;
  onConnectionSettings: () => void;
}) {
  const [known, setKnown] = useState<{ id: string; name: string }[]>([]);
  const [otherProviders, setOtherProviders] = useState<Map<string, string>>(
    () => new Map(),
  );
  const key = connectionCatalogKey(config);
  const found = useAi((state) => state.modelCatalogs[key]);
  const [filter, setFilter] = useState("");
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState("");
  const bridged = config.source === "dsh" && config.transport === "bridge";
  useEffect(() => {
    let live = true;
    void window.desktop
      .aiCatalog()
      .then((result) => {
        if (!live) return;
        const others = new Map<string, string>();
        let current: { id: string; name: string }[] = [];
        for (const provider of result.providers) {
          if (config.source === "dsh" && !bridged && provider.id === config.provider) {
            current = provider.models;
          } else {
            for (const item of provider.models) {
              if (!others.has(item.id)) others.set(item.id, provider.id);
            }
          }
        }
        setOtherProviders(others);
        if (config.source === "dsh" && !bridged) setKnown(current);
      })
      .catch(() => {});
    if (config.source !== "dsh" || !config.provider || !bridged) {
      if (!bridged && config.source !== "dsh") setKnown([]);
      return () => {
        live = false;
      };
    }
    void window.desktop
      .aiBridgeModels(config.provider, config.bridgeUrl)
      .then((result) => {
        if (live) setKnown(result.models);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [bridged, config.bridgeUrl, config.provider, config.source]);

  async function detect() {
    setLoading(true);
    setNotice("");
    try {
      const result = await window.desktop.aiTest(config);
      useAi.getState().rememberModelCatalog(config, result);
      setFilter("");
      setNotice(
        result.models.length
          ? `已读到 ${result.models.length} 个模型`
          : "该连接未列出模型。",
      );
    } catch (error) {
      setNotice(message(error));
    } finally {
      setLoading(false);
    }
  }
  const names = new Map(known.map(({ id, name }) => [id, name]));
  const caps = new Map(
    found?.capabilities?.map(({ id, vision }) => [id, vision]),
  );
  const supportedIds =
    !bridged && config.provider === "workbuddy" && known.length
      ? known.map((m) => m.id)
      : (found?.models ?? known.map(({ id }) => id));
  const supportedSet = new Set(supportedIds);
  const otherProvider = model ? otherProviders.get(model) : undefined;
  const mismatchReason = !model
    ? ""
    : supportedSet.size > 0 && !supportedSet.has(model)
      ? otherProvider
        ? `当前连接「${config.provider || "当前连接"}」不支持「${model}」（它属于 ${otherProvider}）`
        : `当前连接「${config.provider || "当前连接"}」模型列表中不含「${model}」`
      : config.source === "manual" && supportedSet.size === 0 && otherProvider
        ? `当前为手动 API，但「${model}」属于 ${otherProvider}，可能无法调用`
        : "";
  const ids = [
    ...new Set([
      ...supportedIds,
      config.model,
      model,
    ].filter((id): id is string => !!id)),
  ];
  const shown = ids.filter(
    (id) =>
      id === model ||
      `${id} ${names.get(id) ?? ""}`
        .toLowerCase()
        .includes(filter.trim().toLowerCase()),
  );
  return (
    <>
      <label>
        本节点模型
        <div className="graph-prompt-row">
          <select
            aria-label="本节点模型"
            value={model ?? ""}
            onChange={(e) => onChange(e.target.value || undefined)}
          >
            <option value="">
              跟随连接默认
              {config.model
                ? ` · ${names.get(config.model) ?? config.model}`
                : ""}
            </option>
            {shown.map((id) => (
              <option key={id} value={id}>
                {names.get(id) ?? id}
                {id === model && mismatchReason
                  ? " · 当前连接不支持"
                  : caps.get(id) === true
                    ? " · 支持图片"
                    : caps.get(id) === false
                      ? " · 文本"
                      : ""}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="graph-button"
            aria-label="检测节点模型"
            title="读取当前连接的模型列表"
            disabled={loading || (config.source === "dsh" && !config.provider)}
            onClick={() => void detect()}
          >
            <RefreshCw
              size={14}
              className={loading ? "graph-spin" : undefined}
            />
          </button>
        </div>
      </label>
      {ids.length > 12 && (
        <input
          type="search"
          aria-label="搜索节点模型"
          placeholder="搜索模型，如 Grok"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      )}
      <div className="graph-prompt-row graph-prompt-provider">
        <small>
          {config.source === "manual"
            ? "手动 API"
            : `${config.provider || "未选提供商"} · ${bridged ? "DSH Agent" : "API 直连"}`}
        </small>
        <button
          type="button"
          className="graph-button"
          onClick={onConnectionSettings}
        >
          连接设置
        </button>
      </div>
      {mismatchReason && (
        <div className="graph-prompt-row graph-prompt-warning" role="alert">
          <small>{mismatchReason}</small>
          <button
            type="button"
            className="graph-button"
            onClick={() => onChange(undefined)}
          >
            改为跟随连接默认
          </button>
        </div>
      )}
      {notice && <small role="status">{notice}</small>}
    </>
  );
}

export default function GraphPromptSettings({
  options,
  onChange,
  fallbackSize,
  onReset,
  onConnectionSettings,
}: {
  options: GraphPromptOptions;
  onChange: (options: GraphPromptOptions) => void;
  fallbackSize: { width: number; height: number };
  onReset?: () => void;
  onConnectionSettings?: () => void;
}) {
  const localOnly = options.llm === false;
  const config = useAi((state) => state.config);
  const [wdModels,setWdModels]=useState<Awaited<ReturnType<typeof window.desktop.aiModels>>>([]);
  const [wdError,setWdError]=useState("");
  useEffect(()=>{let alive=true;void window.desktop.aiModels().then(rows=>{if(alive)setWdModels(rows)}).catch(e=>{if(alive)setWdError(message(e))});return()=>{alive=false};},[]);
  const changeWd=(patch:Partial<import("../../shared/ai").AiConfig>)=>{
    useAi.getState().patch(patch);
    void useAi.getState().save().then(()=>setWdError("")).catch(e=>setWdError(message(e)));
  };
  const defaults = useStore(
    (state) => state.project.workspace.graphPromptDefaults,
  );
  const [catalog, setCatalog] = useState<GraphSkillCatalogEntry[]>([]);
  const [showSkills, setShowSkills] = useState(false);
  const [loadingSkills, setLoadingSkills] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    void useAi
      .getState()
      .initialize()
      .catch((cause) => setError(message(cause)));
  }, []);
  useEffect(() => {
    void refreshSkills();
  }, []);
  const current = options.skill;
  const format = graphSkillFormatOf(current);
  const builtin = GRAPH_SKILLS.find(({ id }) => id === format)!;
  const custom = config?.graphSkills ?? [];
  const activeCustom =
    typeof current === "object" && "rules" in current ? current : null;
  const activeFile =
    typeof current === "object" && "source" in current ? current : null;
  const fileInfo = catalog.find(({ id }) => id === activeFile?.id);
  const selected = activeFile?.id ?? activeCustom?.id ?? format;
  const sameAsDefault =
    JSON.stringify(options) === JSON.stringify(defaults ?? {});
  const layout = options.layoutSize ?? fallbackSize;

  async function refreshSkills() {
    setLoadingSkills(true);
    setError("");
    try {
      setCatalog(await window.desktop.aiGraphSkills());
    } catch (cause) {
      setError(message(cause));
    } finally {
      setLoadingSkills(false);
    }
  }
  async function chooseDirectory() {
    try {
      const config = await window.desktop.aiChooseSkillDirectory();
      if (config) {
        useAi.getState().patch({ graphSkillDirs: config.graphSkillDirs });
        await refreshSkills();
      }
    } catch (cause) {
      setError(message(cause));
    }
  }
  return (
    <section className="graph-prompt-settings" aria-label="反推模型与 Skill">
      <div className="graph-prompt-row" role="group" aria-label="反推方式">
        <label className="graph-prompt-toggle">
          <input
            type="checkbox"
            aria-label="使用 LLM"
            checked={options.llm!==false}
            onChange={(e) => onChange({ ...options, llm: e.target.checked ? undefined : false })}
          />
          使用 LLM
        </label>
        <label
          className="graph-prompt-toggle"
          title={localOnly ? "复制 AI 请求时附上本地反推标签。正常本地出词仍按图片标签来源处理。" : "先用 WD14 给图片打标，生成提示词和复制 AI 请求都会带上标签。"}
        >
          <input
            type="checkbox"
            aria-label={localOnly?"复制请求附 WD14":"WD14 预反推"}
            checked={options.wd14 !== false}
            onChange={(e) => onChange({ ...options, wd14: e.target.checked ? undefined : false })}
          />
          {localOnly?"复制请求附 WD14":"WD14 预反推"}
        </label>
      </div>
      {config && (localOnly || options.wd14!==false) && (
        <>
          <label>
            WD14 模型
            <select aria-label="右栏 WD14 模型" value={config.wdModel} onChange={e=>changeWd({wdModel:e.target.value})}>
              <option value="">选择 ONNX + CSV</option>
              {!!config.wdModel&&!wdModels.some(m=>m.id===config.wdModel)&&<option value={config.wdModel}>{config.wdModel.split(/[\\/]/).pop()}</option>}
              {wdModels.map(m=><option key={m.id} value={m.id}>{m.name} · {Math.round(m.bytes/1024/1024)}MB</option>)}
            </select>
          </label>
          <div className="ai-thresholds">
            <label>设备
              <select aria-label="右栏 WD14 设备" value={config.wdDevice}
                onChange={e=>changeWd({wdDevice:e.target.value as import("../../shared/ai").AiConfig["wdDevice"]})}>
                <option value="auto">自动（优先 GPU）</option>
                <option value="cuda">GPU（CUDA）</option>
                <option value="cpu">CPU</option>
              </select>
            </label>
            <label>并发 / 批量
              <select aria-label="右栏 WD14 并发" value={config.wdConcurrency}
                onChange={e=>changeWd({wdConcurrency:Number(e.target.value)})}>
                {[1,2,3,4].map(n=><option key={n} value={n}>{n}</option>)}
              </select>
            </label>
          </div>
          <small>自动优先 GPU，不可用时回落 CPU；GPU 共用模型会话，CPU 可并发。</small>
          <WdPerformance config={config} change={changeWd}/>
          <div className="ai-thresholds">
            <label>通用阈值<input type="number" aria-label="右栏 WD14 通用阈值" min={0} max={1} step={0.01}
              key={"wd-general-"+config.threshold} defaultValue={config.threshold}
              onBlur={e=>{const v=Number(e.currentTarget.value);if(e.currentTarget.value!==""&&Number.isFinite(v)&&v>=0&&v<=1&&v!==config.threshold)changeWd({threshold:v});else e.currentTarget.value=String(config.threshold)}} onKeyDown={e=>{if(e.key==="Enter")e.currentTarget.blur()}} /></label>
            <label>角色阈值<input type="number" aria-label="右栏 WD14 角色阈值" min={0} max={1} step={0.01}
              key={"wd-character-"+config.characterThreshold} defaultValue={config.characterThreshold}
              onBlur={e=>{const v=Number(e.currentTarget.value);if(e.currentTarget.value!==""&&Number.isFinite(v)&&v>=0&&v<=1&&v!==config.characterThreshold)changeWd({characterThreshold:v});else e.currentTarget.value=String(config.characterThreshold)}} onKeyDown={e=>{if(e.key==="Enter")e.currentTarget.blur()}} /></label>
          </div>
          {wdError&&<small role="alert">{wdError}</small>}
          <small>参数自动保存；仅选择 WD14 的图片或人物卡使用本模型，导入或人物库标签不运行模型。</small>
        </>
      )}
      {localOnly&&<small>仅本地标签 · 按所选来源出词，Skill 保留可编辑。</small>}
      <label>
        扩写 Skill
        <div className="graph-prompt-row">
          <select
            aria-label="扩写 Skill"
            value={selected}
            title={fileInfo?.description || builtin.help}
            onChange={(event) => {
              setError("");
              const picked = event.target.value;
              const file = catalog.find(({ id }) => id === picked);
              const skill = file
                ? {
                    source: file.source,
                    id: file.id,
                    name: file.name,
                    format: file.format,
                  }
                : (custom.find(({ id }) => id === picked) ??
                  GRAPH_SKILLS.find(({ id }) => id === picked)?.id);
              if (skill) {
                rememberGraphSkill(skill);
                onChange({ ...options, skill });
              }
            }}
          >
            <optgroup label="内置">
              {GRAPH_SKILLS.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </optgroup>
            {(["DSH", "Codex", "本地目录"] as const).map((origin) => {
              const entries = catalog.filter(
                (entry) => entry.origin === origin,
              );
              return (
                entries.length > 0 && (
                  <optgroup key={origin} label={origin}>
                    {entries.map(({ id, name }) => (
                      <option key={id} value={id}>
                        {name}
                      </option>
                    ))}
                  </optgroup>
                )
              );
            })}
            {activeFile && !fileInfo && (
              <option value={activeFile.id}>
                {activeFile.name} · {loadingSkills ? "正在查找" : "文件未找到"}
              </option>
            )}
            {activeCustom &&
              !custom.some((item) => item.id === activeCustom.id) && (
                <option value={activeCustom.id}>
                  {activeCustom.name} · 已保存副本
                </option>
              )}
            {!!custom.length && (
              <optgroup label="旧版已保存预设">
                {custom.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
          <button
            type="button"
            className="graph-button"
            aria-label="管理 Skill 来源"
            aria-expanded={showSkills}
            title="刷新现有 Skill，或添加其他 SKILL.md 目录"
            onClick={() => setShowSkills(!showSkills)}
          >
            <BookOpen size={14} />
          </button>
        </div>
      </label>
      {showSkills && (
        <div className="graph-prompt-editor" aria-label="Skill 来源">
          <small>
            {fileInfo?.description ||
              "自动读取现有的 DSH 和 Codex Skill。也可添加其他 SKILL.md 所在目录。"}
          </small>
          <div className="graph-prompt-row">
            <button
              type="button"
              className="graph-button"
              disabled={loadingSkills}
              onClick={() => void refreshSkills()}
            >
              刷新 Skill 列表
            </button>
            <button
              type="button"
              className="graph-button"
              onClick={() => void chooseDirectory()}
            >
              添加 Skill 目录
            </button>
          </div>
        </div>
      )}
      {activeFile && (
        <label title="按所选格式组织该 Skill 的反推结果。">
          Skill 输出格式
          <select
            aria-label="Skill 输出格式"
            value={format}
            onChange={(event) => {
              const picked = GRAPH_SKILLS.find(
                ({ id }) => id === event.target.value,
              );
              if (picked)
                onChange({
                  ...options,
                  skill: { ...activeFile, format: picked.id },
                });
            }}
          >
            {GRAPH_SKILLS.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
      )}
      {!localOnly && (
        <>
          {config && (
            <GraphModelPicker
              key={connectionCatalogKey(config)}
              config={config}
              model={options.model}
              onChange={(model) => onChange({ ...options, model })}
              onConnectionSettings={
                onConnectionSettings ??
                (() => window.dispatchEvent(new Event("ai:settings")))
              }
            />
          )}
          <small>角色方位用于指导生成。收到正文直接保留，不自动重试。</small>
          {format === "tags" && (
            <small>纯标签无法可靠表达多人站位，建议选自然语言或 Layout。</small>
          )}
          {format === "layout" && (
            <GraphResolution
              label="Layout"
              size={layout}
              update={(layoutSize) => onChange({ ...options, layoutSize })}
              reset={
                options.layoutSize
                  ? () => onChange({ ...options, layoutSize: undefined })
                  : undefined
              }
            />
          )}
        </>
      )}
      <div className="graph-prompt-row">
        <button
          type="button"
          className="graph-button"
          title="项目内未单独配置的反推节点和快速反推会使用这组设置。"
          disabled={sameAsDefault}
          onClick={() =>
            useStore.getState().workspace({ graphPromptDefaults: options })
          }
        >
          {sameAsDefault ? "当前项目默认" : "设为项目默认"}
        </button>
        {onReset && (
          <button type="button" className="graph-button" onClick={onReset}>
            恢复项目默认
          </button>
        )}
      </div>
      {error && <small role="alert">{error}</small>}
    </section>
  );
}
