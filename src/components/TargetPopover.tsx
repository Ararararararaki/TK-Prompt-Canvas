import { characterLabel, seriesLabel } from "../../shared/character-localization";
import { useEffect, useState } from "react";
import {
  X,
  Sparkles,
  MessageSquare,
  Search,
  FolderOpen,
  Play,
  ScanLine,
} from "lucide-react";
import { useStore } from "../core/store";
import { useAi } from "../core/ai";
import {
  bounds,
  worldMatrix,
  worldToScreen,
} from "../../shared/scene/geometry";
import { promptTarget } from "../../shared/scene/regions";
import { promptUpdate } from "../core/prompts";
import { PromptField } from "./PromptInspector";
import TagSearchInput from "./TagSearchInput";
import {
  INTERROGATION_PIPELINES,
  type InterrogationPipeline,
} from "../../shared/ai";
import {
  characterSourceLabel,
  replacementQuery,
} from "../../shared/characters";
import type { CharacterSearch } from "../../shared/characters";
import type { CharacterReference } from "../../shared/model";

function TargetEditor({ id, onClose }: { id: string; onClose: () => void }) {
  const p = useStore((s) => s.project),
    config = useAi((s) => s.config),
    starting = useAi((s) => s.starting),
    jobs = useAi((s) => s.jobs);
  const [instruction, setInstruction] = useState(""),
    [query, setQuery] = useState(""),
    [online, setOnline] = useState(true),
    [result, setResult] = useState<CharacterSearch | null>(null),
    [searching, setSearching] = useState(false),
    [replacement, setReplacement] = useState<CharacterReference | null>(null),
    [message, setMessage] = useState(""),
    [pipeline, setPipeline] = useState<InterrogationPipeline>("wd14-layout"),
    [picker, setPicker] = useState(false);
  const n = promptTarget(p, id);
  if (!n) return null;
  const running = jobs.some(
    (j) => j.projectId === p.id && ["running", "queued"].includes(j.status),
  );
  const search = async (value = query) => {
    if (!value.trim()) return;
    setSearching(true);
    setMessage("");
    try {
      setResult(await window.desktop.characterSearch(value, online));
    } catch (e) {
      setMessage(String(e));
    } finally {
      setSearching(false);
    }
  };
  const start = async (discover = false) => {
    setMessage("");
    const name = replacementQuery(instruction);
    if ((name || replacement) && pipeline === "wd14-tags" && !discover) {
      setMessage("角色替换需要 LLM，请选择带描述的反推预设。");
      return;
    }
    try {
      const task = [
        config?.instruction,
        instruction ? "当前选中区域指导：" + instruction : "",
      ]
        .filter(Boolean)
        .join("\n");
      const selectedPipeline = discover ? "wd14-layout" : pipeline;
      const job = await useAi
        .getState()
        .start(
          selectedPipeline === "wd14-tags" ? "wd14" : "vision",
          [id],
          task,
          {
            pipeline: selectedPipeline,
            discoverRegions: discover,
            characterQueries:
              !replacement && !discover && replacementQuery(task)
                ? { [id]: replacementQuery(task) }
                : {},
            replacements: replacement && !discover ? { [id]: replacement } : {},
          },
        );
      window.dispatchEvent(
        new CustomEvent("prompt:results", { detail: job.id }),
      );
      setMessage("已提交，WD14 和最终结果将直接显示在底栏。");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <>
      <div className="target-popover-heading">
        <span>
          <ScanLine size={14} />
          <strong>{n.name}</strong>
        </span>
        <button aria-label="关闭区域指导" onClick={onClose}>
          <X size={15} />
        </button>
      </div>
      <PromptField
        key={id}
        label="浮窗区域提示词"
        value={n.description}
        onCommit={(description) =>
          useStore.getState().command(promptUpdate(p, id, { description }))
        }
      />
      <label className="compact-field">
        只指导这个区域
        <textarea
          aria-label="区域 Agent 指导词"
          value={instruction}
          onChange={(e) => setInstruction(e.target.value)}
          placeholder="例如：把这里的人物换成星野，保留服装和姿态。"
          onKeyDown={(e) => {
            if (e.key === "Enter" && e.ctrlKey) {
              e.preventDefault();
              void start();
            }
          }}
        />
      </label>
      <div className="target-editor-options">
        <select
          aria-label="浮窗反推预设"
          value={pipeline}
          onChange={(e) => setPipeline(e.target.value as InterrogationPipeline)}
        >
          {INTERROGATION_PIPELINES.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <button
          className={picker ? "active" : ""}
          onClick={() => {
            setPicker(!picker);
            if (!query) setQuery(replacementQuery(instruction));
          }}
        >
          <UserIcon />
          换角色
        </button>
      </div>
      {picker && (
        <section className="character-picker">
          <TagSearchInput
            label="查询角色名称或作品"
            source="danbooru"
            value={query}
            setValue={setQuery}
            whole
            charactersOnly
            onSubmit={() => void search()}
          >
            <button
              type="button"
              className="icon-button"
              aria-label="查询角色"
              disabled={searching || !query.trim()}
              onClick={() => void search()}
            >
              <Search size={14} />
            </button>
          </TagSearchInput>
          <div className="character-source-options">
            <label>
              <input
                type="checkbox"
                checked={online}
                onChange={(e) => setOnline(e.target.checked)}
              />
              联网补全
            </label>
            <button
              disabled={searching}
              onClick={() =>
                void window.desktop
                  .characterChooseLibrary()
                  .then((file) => {
                    if (file) {
                      setMessage("已连接离线索引；原文件保持只读。");
                      if (query) void search();
                    }
                  })
                  .catch((e) => setMessage(String(e)))
              }
            >
              <FolderOpen size={12} />
              连接离线索引
            </button>
          </div>
          {searching && <small className="hint">查询角色资料…</small>}
          <div className="character-results">
            {result?.results.map((ref) => (
              <button
                key={ref.id}
                className={replacement?.id === ref.id ? "selected" : ""}
                onClick={() => {
                  setReplacement(ref);
                  setMessage(
                    "已选目标身份。换人时沿用这张图的服装、姿态和场景。",
                  );
                }}
              >
                <strong>{characterLabel(ref)}</strong>
                <span>{seriesLabel(ref.series)}</span>
                <small>{ref.features.slice(0, 5).join(" · ")}</small>
                <i title={ref.sourceUrl}>{characterSourceLabel[ref.source]}</i>
              </button>
            ))}
          </div>
          {result && !result.results.length && (
            <p className="hint">
              {result.status === "empty"
                ? "没有匹配条目，请尝试角色英文名或作品名。"
                : result.messages.join(" ")}
            </p>
          )}
        </section>
      )}
      {replacement && (
        <div className="replacement-chip">
          目标：{characterLabel(replacement)} · {seriesLabel(replacement.series)}
          <button
            aria-label="取消角色替换"
            onClick={() => setReplacement(null)}
          >
            <X size={11} />
          </button>
        </div>
      )}
      {message && (
        <p className="target-popover-message" role="status">
          {message}
        </p>
      )}
      <div className="target-popover-actions">
        <button
          disabled={!config || starting || running}
          onClick={() => void start(true)}
        >
          <ScanLine size={12} />
          LLM 细分此区域
        </button>
        <button
          className="primary"
          disabled={!config || starting || running}
          onClick={() => void start()}
        >
          <Play size={13} />
          {starting ? "提交中" : replacement ? "应用换人" : "反推此区域"}
        </button>
      </div>
    </>
  );
}
function UserIcon() {
  return <MessageSquare size={12} />;
}
export default function TargetPopover({
  width,
  height,
}: {
  width: number;
  height: number;
}) {
  const p = useStore((s) => s.project),
    selection = useStore((s) => s.selection),
    tool = useStore((s) => s.tool),
    [opened, setOpened] = useState<string | null>(null);
  useEffect(() => {
    const open = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      if (promptTarget(useStore.getState().project, id)) {
        useStore.getState().select([id]);
        setOpened(id);
      }
    };
    window.addEventListener("prompt:guide", open);
    return () => window.removeEventListener("prompt:guide", open);
  }, []);
  useEffect(() => {
    if (opened && selection[0] !== opened) setOpened(null);
  }, [selection.join("\0")]);
  const n = selection.length === 1 ? promptTarget(p, selection[0]) : undefined;
  if (!n?.sourceAssetId || tool !== "select") return null;
  const b = bounds(n, worldMatrix(p, n)),
    q = worldToScreen({ x: b.x + b.width, y: b.y }, p.workspace.viewport);
  const left = Math.min(
      Math.max(8, q.x + 10),
      Math.max(8, width - (opened ? 346 : 128)),
    ),
    top = Math.min(
      Math.max(10, q.y),
      Math.max(10, height - (opened ? Math.min(560, height - 24) : 38)),
    );
  return opened === n.id ? (
    <div
      className="target-popover"
      style={{ left, top, maxHeight: height - top - 12 }}
      role="dialog"
      aria-modal="false"
      aria-label="区域提示词与指导"
    >
      <TargetEditor key={n.id} id={n.id} onClose={() => setOpened(null)} />
    </div>
  ) : (
    <button
      className="target-prompt-trigger"
      style={{ left, top }}
      onClick={() => setOpened(n.id)}
    >
      <Sparkles size={12} />
      提示词 / 指导
    </button>
  );
}
