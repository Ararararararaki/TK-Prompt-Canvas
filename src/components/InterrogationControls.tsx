import { characterLabel, seriesLabel } from "../../shared/character-localization";
import { useRef, useState } from "react";
import { Play, ScanLine, Settings2, Square, X } from "lucide-react";
import { useAi } from "../core/ai";
import { useStore } from "../core/store";
import {
  INTERROGATION_PIPELINES,
  type InterrogationPipeline,
} from "../../shared/ai";
import { aiTargets } from "../../shared/ai-targets";
import {
  replacementQuery,
  CHARACTER_LIBRARY,
  characterSourceLabel,
  type CharacterSearch,
} from "../../shared/characters";
import type { CharacterReference } from "../../shared/model";
import { promptTarget } from "../../shared/scene/regions";
import { promptUpdate } from "../core/prompts";
import { creationCharacterQuery } from "../../shared/creation";
export default function InterrogationControls() {
  const config = useAi((s) => s.config),
    starting = useAi((s) => s.starting),
    jobs = useAi((s) => s.jobs),
    p = useStore((s) => s.project),
    selection = useStore((s) => s.selection),
    [scope, setScope] = useState<"selection" | "canvas">("selection"),
    [message, setMessage] = useState(""),
    [matches, setMatches] = useState<CharacterSearch | null>(null),
    [guidance, setGuidance] = useState(
      () => promptTarget(p, selection[0] ?? "")?.analysis?.guidance ?? "",
    ),
    [mode, setMode] = useState<"interrogate" | "create">(() => {
      const target = promptTarget(p, selection[0] ?? ""),
        asset = p.assets.find((a) => a.id === target?.sourceAssetId);
      return target?.sourceAssetId &&
        asset?.metadata?.provenance?.library !== CHARACTER_LIBRARY
        ? "interrogate"
        : "create";
    }),
    [characterQuery, setCharacterQuery] = useState(""),
    [looking, setLooking] = useState(false);
  const creating = mode === "create";
  const selectedId = selection.length === 1 ? selection[0] : undefined;
  const selected = selectedId ? promptTarget(p, selectedId) : undefined;
  const character = selected?.analysis?.creationCharacter;
  const bound = p.entities.find((e) => e.id === selected?.entityId)?.character;
  const shownCharacter = character ?? bound;
  const searchQuery = characterQuery.trim() || creationCharacterQuery(guidance);
  const needsCharacterSelection =
    matches &&
    matches.results.length > 1 &&
    !matches.results.some((ref) => ref.id === character?.id);
  const lookupSequence = useRef(0);
  const creationTargets = selection
    .map((id) => promptTarget(p, id))
    .filter((n) => n && n.kind !== "group");
  const selectCharacter = (ref?: CharacterReference) => {
    const s = useStore.getState();
    if (!selectedId || s.project.id !== p.id || s.selection[0] !== selectedId)
      return;
    const n = promptTarget(s.project, selectedId);
    if (
      !n ||
      (ref
        ? n.analysis?.creationCharacter?.id === ref.id
        : !n.analysis?.creationCharacter)
    )
      return;
    s.command(
      promptUpdate(s.project, n.id, {
        analysis: { ...n.analysis, creationCharacter: ref },
      }),
    );
  };
  const lookupCharacter = async () => {
    if (!searchQuery || !selected || selected.kind === "group") return;
    const seq = ++lookupSequence.current;
    setMessage("");
    setLooking(true);
    try {
      const found = await window.desktop.characterSearch(searchQuery, true);
      if (seq !== lookupSequence.current) return;
      setMatches(found);
      if (found.results.length === 1) {
        selectCharacter(found.results[0]);
      } else if (!found.results.length) {
        setMessage(
          found.messages.join(" ") ||
            "查库无结果；可补充作品或直接按创作要求扩写",
        );
      }
    } catch (e) {
      if (seq === lookupSequence.current) setMessage(String(e));
    } finally {
      if (seq === lookupSequence.current) setLooking(false);
    }
  };
  const saveGuidance = () => {
    const s = useStore.getState(),
      n =
        selectedId && s.project.id === p.id
          ? promptTarget(s.project, selectedId)
          : undefined;
    if (n && guidance !== (n.analysis?.guidance ?? ""))
      s.command(
        promptUpdate(s.project, n.id, {
          analysis: { ...n.analysis, guidance },
        }),
      );
  };
  const pipeline =
    config?.pipeline ??
    (config?.preset === "moss-regions" ? "wd14-layout" : "wd14-supplement");
  const running = jobs.find(
    (j) => j.projectId === p.id && ["queued", "running"].includes(j.status),
  );
  const target = aiTargets(p, selection, scope);
  const start = async (discover = false) => {
    try {
      setMessage("");
      if (creating && needsCharacterSelection)
        throw Error("请选择要使用的角色资料");
      const replacement = creating ? character : undefined;
      saveGuidance();
      const name = creating ? searchQuery : replacementQuery(guidance);
      if (name && scope !== "selection")
        throw Error("换角色请先选中要修改的图片或区域");
      const opts = {
        pipeline: discover ? ("wd14-layout" as const) : pipeline,
        discoverRegions: discover,
        characterQueries:
          !discover && !replacement && name && selection.length === 1
            ? { [selection[0]]: name }
            : {},
        replacements:
          replacement &&
          scope === "selection" &&
          selection.length === 1 &&
          !discover
            ? { [selection[0]]: replacement }
            : {},
      };
      const ids =
        creating || discover ? selection : target.nodes.map((n) => n.id);
      const job = await useAi
        .getState()
        .start(
          creating
            ? "create"
            : discover || pipeline !== "wd14-tags"
              ? "vision"
              : "wd14",
          ids,
          [
            creating ? "" : config?.instruction,
            guidance
              ? `User guidance for ${scope === "selection" ? selection.join(", ") : "all selected canvas targets"}: ${guidance}`
              : "",
          ]
            .filter(Boolean)
            .join("\n"),
          opts,
        );
      window.dispatchEvent(
        new CustomEvent("prompt:results", { detail: job.id }),
      );
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <section
      className="interrogation-controls"
      data-testid="interrogation-controls"
    >
      <div>
        <div className="creation-mode" role="group" aria-label="描述工作方式">
          <button
            aria-pressed={!creating}
            onClick={() => setMode("interrogate")}
          >
            图片反推
          </button>
          <button
            aria-pressed={creating}
            onClick={() => {
              setMode("create");
              setScope("selection");
            }}
          >
            区域创作
          </button>
        </div>
        <label className="section-label">
          {creating ? "创作要求" : "反推建议"}
        </label>
        <textarea
          className="interrogation-instruction"
          aria-label="右栏反推指导词"
          value={guidance}
          placeholder={
            creating
              ? "例如：让星野在这个框里坐在椅子上喝茶，柔和的侧光。"
              : "例如：这个角色具体是谁？或把左边人物换成星野，保留服装和姿态。"
          }
          onBlur={saveGuidance}
          onChange={(e) => setGuidance(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && e.ctrlKey) {
              e.preventDefault();
              void start();
            }
          }}
        />
        {creating && selected && selected.kind !== "group" && (
          <div className="creation-character-search">
            <input
              aria-label="创作角色查库"
              value={characterQuery}
              placeholder="角色 / 作品（也可从创作要求识别）"
              onChange={(e) => {
                setCharacterQuery(e.target.value);
                lookupSequence.current++;
                setLooking(false);
                setMatches(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !looking) {
                  e.preventDefault();
                  void lookupCharacter();
                }
              }}
            />
            <button
              disabled={looking || !searchQuery}
              onClick={() => void lookupCharacter()}
            >
              {looking ? "查找中" : "查库"}
            </button>
          </div>
        )}
        {shownCharacter && (
          <small
            className="creation-bound-character"
            title={shownCharacter.sourceUrl}
          >
            {character ? "创作角色" : "当前身份"} · {shownCharacter.name} ·{" "}
            {characterSourceLabel[shownCharacter.source]}{" "}
            <code>{shownCharacter.id}</code>
            {character && (
              <button
                aria-label="取消已选角色资料"
                onClick={() => {
                  selectCharacter();
                  setCharacterQuery("");
                  setMatches(null);
                }}
              >
                <X size={12} />
              </button>
            )}
          </small>
        )}
        {creating && matches && matches.results.length > 1 && (
          <div className="sidebar-character-matches">
            {matches.results.slice(0, 10).map((ref) => (
              <button
                key={ref.id}
                className={character?.id === ref.id ? "selected" : ""}
                onClick={() => selectCharacter(ref)}
              >
                <strong>{characterLabel(ref)}</strong>
                <small>
                  {seriesLabel(ref.series)} · {characterSourceLabel[ref.source]}
                </small>
              </button>
            ))}
          </div>
        )}
        {!creating && (
          <select
            aria-label="右栏反推预设"
            value={pipeline}
            disabled={!config || starting}
            onChange={(e) =>
              useAi
                .getState()
                .patch({ pipeline: e.target.value as InterrogationPipeline })
            }
          >
            {INTERROGATION_PIPELINES.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        )}
        <div className="interrogation-range">
          {!creating && (
            <select
              aria-label="右栏处理范围"
              value={scope}
              onChange={(e) => setScope(e.target.value as typeof scope)}
            >
              <option value="selection">当前选择</option>
              <option value="canvas">整个画布</option>
            </select>
          )}
          <small>
            {creating
              ? `${creationTargets.length} 个创作区域 · 无需 WD14`
              : `${target.nodes.length} 区域 · ${target.sources} 来源`}
          </small>
        </div>
        <details className="guidance-fold">
          <summary>附加要求</summary>
          <textarea
            aria-label="右栏附加要求"
            value={config?.extra ?? ""}
            onChange={(e) => useAi.getState().patch({ extra: e.target.value })}
            placeholder="需要保留的词语或额外限制"
          />
        </details>
        <div className="interrogation-buttons">
          <button
            className="primary"
            disabled={
              !config ||
              starting ||
              looking ||
              !!running ||
              (creating
                ? !creationTargets.length ||
                  !guidance.trim() ||
                  !!needsCharacterSelection
                : !target.nodes.length)
            }
            onClick={() => void start()}
          >
            <Play size={12} />
            {starting ? "提交中" : creating ? "扩写创作" : "开始反推"}
          </button>
          <button
            disabled={
              starting ||
              !!running ||
              (!creating && (!config || selection.length !== 1))
            }
            onClick={() =>
              creating
                ? useStore.setState({ tool: "create" })
                : void start(true)
            }
          >
            <ScanLine size={12} />
            {creating ? "新建创作框" : "LLM 细分"}
          </button>
        </div>
        {running && (
          <button
            className="cancel-inline"
            onClick={() => void useAi.getState().cancel(running.id)}
          >
            <Square size={11} />
            {running.done}/{running.total} · 取消
          </button>
        )}
        {message && (
          <p className="inline-error" role="alert" title={message}>
            {message}
          </p>
        )}
        <button
          className="advanced-ai-link"
          onClick={() => window.dispatchEvent(new CustomEvent("ai:settings"))}
        >
          <Settings2 size={12} />
          模型 / 阈值 / 并发{" "}
          <small>
            WD14 {config?.wdConcurrency ?? 2} · LLM{" "}
            {config?.transport === "bridge" ? 1 : (config?.llmConcurrency ?? 2)}
          </small>
        </button>
      </div>
    </section>
  );
}
