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
  const key = connectionCatalogKey(config);
  const found = useAi((state) => state.modelCatalogs[key]);
  const [filter, setFilter] = useState("");
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState("");
  const bridged = config.source === "dsh" && config.transport === "bridge";
  useEffect(() => {
    if (config.source !== "dsh" || !config.provider) return;
    let live = true;
    const load = bridged
      ? window.desktop
          .aiBridgeModels(config.provider, config.bridgeUrl)
          .then((result) => result.models)
      : window.desktop
          .aiCatalog()
          .then(
            (result) =>
              result.providers.find(({ id }) => id === config.provider)
                ?.models ?? [],
          );
    void load
      .then((list) => {
        if (live) setKnown(list);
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
  const ids = [
    ...new Set(
      [
        ...(found?.models ?? known.map(({ id }) => id)),
        config.model,
        model,
      ].filter((id): id is string => !!id),
    ),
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
                {caps.get(id) === true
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
  const config = useAi((state) => state.config);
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
      <label
        className="graph-prompt-toggle"
        title="开启时先用 WD14 给图片打标，再把标签和图片一起给所选模型。关闭后只发送图片，不调用 WD14。"
      >
        <input
          type="checkbox"
          checked={options.wd14 !== false}
          onChange={(e) =>
            onChange({ ...options, wd14: e.target.checked ? undefined : false })
          }
        />
        WD14 预反推
      </label>
      <label className="graph-prompt-toggle" title="检查指定角色与画面位置。位置错误时最多多调用一次模型，和格式重试共用一次额度。">
        <input type="checkbox" checked={options.correctBindings!==false} onChange={e=>onChange({...options,correctBindings:e.target.checked})}/>换人出错自动纠正一次（可能增加一次调用）
      </label>
      {format==="tags" && <small>纯标签无法可靠表达多人站位，建议选自然语言或 Layout。</small>}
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
