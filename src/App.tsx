import {usePuzzleBus} from "./core/workbench-drop";
import {History as PromptClock} from "lucide-react";
import {openHistory} from "./components/PromptHistory";
import { ReleaseNotes } from "./components/ReleaseNotes";
import { useEffect, useRef, useState } from "react";
import { MotionConfig, AnimatePresence, motion } from "motion/react";
import {
  Minus,
  Square,
  X,
  FolderOpen,
  Save,
  Undo2,
  Redo2,
  Download,
  Settings2,
  PanelLeftClose,
  PanelRightClose,
  PanelBottomClose,
  PanelLeftOpen,
  PanelRightOpen,
  PanelBottomOpen,
  Plus,
  Grid2X2,
  Grid3X3,
  ChevronDown,
  Magnet,
  Check,
  LoaderCircle,
  Keyboard,
  Scissors,
  Combine,
  Layers3,
  Sparkles,
  Bot,
} from "lucide-react";
import { useStore } from "./core/store";
import { useAi } from "./core/ai";
import { save, open, flush, newProject, exportOutput } from "./core/actions";
import { installAgentBridge } from "./agent/bridge";
import {
  installShortcuts,
  shortcuts,
  keyString,
  shortcutSettings,
} from "./core/shortcuts";
import Canvas from "./components/Canvas";
import GraphCanvas from "./components/GraphCanvas";
import "./components/graph-canvas.css";
import "./studio.css";
import { DrawerGrip } from "./components/StudioTools";
import {newProjectWithSkill} from "./core/graph-prompt-prefs";
import {useWorkbenchMode} from "./core/workbench-drop";
import { isWorkflowView } from "./core/workbench-view";
import Library from "./components/Library";
import Inspector from "./components/Inspector";
import LayerBrowser from "./components/LayerBrowser";
import PromptDock from "./components/PromptDock";
import SplitDialog from "./components/SplitDialog";
import GridSettings from "./components/GridSettings";
import GenerationStudio from "./components/GenerationStudio";
import AiStudio from "./components/AiStudio";
import AgentStudio from "./components/AgentStudio";
import { revision } from "../shared/scene/commands";
import { Dialog, IconButton, Resizer } from "./components/Controls";
declare const __APP_VERSION__: string;
let boot: Promise<void> | null = null;
function bootstrap() {
  return (boot ??= (async () => {
    const s = useStore.getState();
    try {
      const r = await window.desktop.bootstrap();
      s.load(r.project ?? newProjectWithSkill(), r.file);
      if (r.warnings?.length) s.notify(r.warnings.join("\n"));
      if (r.missing.length || r.changed.length)
        s.notify(
          [
            r.missing.length ? `${r.missing.length} 张素材离线` : "",
            r.changed.length ? `${r.changed.length} 张素材已变化` : "",
          ]
            .filter(Boolean)
            .join("，"),
        );
    } catch (e) {
      s.notify("加载失败：" + String(e));
      useStore.setState({ ready: true, loadFailed: true });
    }
  })());
}
type AppTheme = "beige" | "dark" | "light";
const THEME_PREF_KEY = "tk-theme-pref-v1";
function readThemePref(): AppTheme {
  try {
    const saved = localStorage.getItem(THEME_PREF_KEY);
    if (saved === "beige" || saved === "dark" || saved === "light") return saved;
  } catch {}
  return "beige";
}

function Settings({
  theme,
  onThemeChange,
  onClose,
}: {
  theme: AppTheme;
  onThemeChange: (next: AppTheme) => void;
  onClose: () => void;
}) {
  const w = useStore((s) => s.project.workspace),
    [keys, setKeys] = useState<Record<string, string>>(shortcutSettings);
  return (
    <Dialog title="工作区设置" onClose={onClose}>
      <div className="settings-content">
        <label>
          外观
          <select
            aria-label="主题"
            value={theme}
            onChange={(e) => onThemeChange(e.target.value as AppTheme)}
          >
            <option value="beige">米色 · 暖纸</option>
            <option value="light">浅色 · 纸白</option>
            <option value="dark">深色 · 石墨</option>
          </select>
        </label>
        <label>
          动效强度
          <select
            aria-label="动效强度"
            value={w.motion}
            onChange={(e) =>
              useStore.getState().workspace({ motion: e.target.value as any })
            }
          >
            <option value="off">关闭</option>
            <option value="subtle">轻柔</option>
            <option value="expressive">灵动</option>
          </select>
        </label>
        <div className="settings-buttons">
          <button
            onClick={() =>
              useStore
                .getState()
                .workspace({ left: 296, right: 292, dock: 174 })
            }
          >
            恢复默认面板布局
          </button>
          <button onClick={() => void window.desktop.revealData()}>
            打开本地数据目录
          </button>
        </div>
        <h3>
          <Keyboard size={15} />
          快捷键
        </h3>
        <p className="hint">点击组合键字段，然后按下新的组合键。</p>
        <div className="shortcut-list">
          {shortcuts.map((s) => (
            <label key={s.id}>
              <span>{s.label}</span>
              <input
                aria-label={`快捷键 ${s.label}`}
                readOnly
                value={keys[s.id] || s.key}
                onKeyDown={(e) => {
                  e.preventDefault();
                  if (
                    ["Control", "Shift", "Alt", "Meta", "Tab"].includes(e.key)
                  )
                    return;
                  const value = keyString(e.nativeEvent);
                  if (!value.includes("Ctrl")) return;
                  if (
                    shortcuts.some(
                      (other) =>
                        other.id !== s.id &&
                        (keys[other.id] || other.key) === value,
                    )
                  ) {
                    useStore.getState().notify("该组合键已被其他操作使用");
                    return;
                  }
                  const next = { ...keys, [s.id]: value };
                  setKeys(next);
                  localStorage.setItem("tk-shortcuts", JSON.stringify(next));
                }}
              />
            </label>
          ))}
        </div>
        <p className="hint">
          两种画布都可以按住中键拖动平移，包括节点上方。工作流用滚轮缩放，场景排版用
          Ctrl 加滚轮缩放，按住 Space 拖动平移，Shift
          追加选择。左向右框选完全包含，右向左框选相交。减少动态效果遵循 Windows
          设置。
        </p>
      </div>
    </Dialog>
  );
}
export default function App() {
  const p = useStore((s) => s.project),
    past = useStore((s) => s.past.length),
    future = useStore((s) => s.future.length),
    ids = useStore((s) => s.selection),
    selected = ids.length,
    state = useStore((s) => s.saveState),
    undoProject=useStore(s=>s.toastUndoProject),toast = useStore((s) => s.toast),
    busy = useStore((s) => s.busy),
    ready = useStore((s) => s.ready),
    loadFailed = useStore((s) => s.loadFailed),
    [settings, setSettings] = useState(false),
    [generationOpen, setGenerationOpen] = useState(false),
    [generationTab, setGenerationTab] = useState<"loras" | "workflow">("loras"),
    [aiOpen, setAiOpen] = useState(false),
    [agentOpen, setAgentOpen] = useState(false),
    [agentPlan, setAgentPlan] = useState(""),
    [gridSettings, setGridSettings] = useState(false),
    [splitId, setSplitId] = useState<string | null>(null),
    [themePref, setThemePref] = useState<AppTheme>(readThemePref);
  const applyTheme = (next: AppTheme) => {
    setThemePref(next);
    try {
      localStorage.setItem(THEME_PREF_KEY, next);
    } catch {}
    useStore.getState().workspace({ theme: next });
  };
  const [workflowSelection, setWorkflowSelection] = useState<string[]>([]);
  const instructionInput = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    void bootstrap();
    const aiSettings = () => setAiOpen(true);
    window.addEventListener("ai:settings", aiSettings);
    const remove = installShortcuts(),
      unbridge = installAgentBridge(),
      close = window.desktop.onClosing(async () => {
        instructionInput.current?.blur();
        await useAi.getState().flushConfig();
        await flush();
      });
    if (window.desktop.isTest)
      window.__canvasRead = () => {
        const s = useStore.getState();
        return {
          project: s.project,
          selection: s.selection,
          editing: s.editing,
          ready: s.ready,
        };
      };
    return () => {
      window.removeEventListener("ai:settings", aiSettings);
      remove();
      unbridge();
      close();
    };
  }, []);
  const boardId=usePuzzleBus(s=>s.activeBoardId)??undefined,groupId=usePuzzleBus(s=>s.activeGroupId)??undefined;
  const sceneRevision = revision(p),
    selectionKey = ids.join("\0");
  useEffect(() => {
    if (ready && !loadFailed)
      void window.desktop
        .agentPublish(p, ids,{boardId,groupId})
        .catch((e) =>
          useStore.getState().notify("Agent 场景同步失败：" + String(e)),
        );
  }, [ready, loadFailed, sceneRevision, selectionKey,boardId,groupId]);
  useEffect(() => {
    if (!ready || loadFailed) return;
    const timer = setTimeout(() => void flush().catch(() => {}), 1100);
    return () => clearTimeout(timer);
  }, [p, ready, loadFailed]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => useStore.getState().notify(""), 7000);
    return () => clearTimeout(timer);
  }, [toast,!!undoProject]);
  const w = p.workspace;
  const {workflowMode,setWorkflowMode}=useWorkbenchMode();
  const workflowView = isWorkflowView(p);
  const studio=workflowView && workflowMode==="puzzle";
  const leftKey="tk-studio-left:"+p.id;
  function resizeLeft(left:number){
    try {if(left || w.left) localStorage.setItem(leftKey,String(left||w.left))} catch {}
    useStore.getState().workspace({left});
  }
  function toggleLeft(){
    if(!studio) return useStore.getState().workspace({left:w.left?0:296});
    let last=296;
    try {last=Number(localStorage.getItem(leftKey))||296} catch {}
    resizeLeft(w.left?0:Math.max(150,Math.min(500,last)));
  }
  useEffect(() => setWorkflowSelection([]), [p.id, workflowView]);
  const liveGraphSelection = workflowSelection.filter((id) =>
    p.promptGraph.nodes.some((node) => node.id === id),
  );
  const switchView = (editorView: "workflow" | "layout") => {
    instructionInput.current?.blur();
    const store = useStore.getState();
    store.select([]);
    store.workspace({ editorView });
  };
  const single = ids.length === 1 ? p.nodes.find((n) => n.id === ids[0]) : null,
    canSplit = single && ["image", "fragment"].includes(single.kind),
    splitRecord = p.nodes.find((n) => ids.includes(n.id) && n.splitId)?.splitId;
  return (
    <MotionConfig
      reducedMotion={w.motion === "off" ? "always" : "user"}
      transition={{
        duration:
          w.motion === "off" ? 0 : w.motion === "expressive" ? 0.26 : 0.16,
      }}
    >
      <main className="app" data-studio={studio?"yes":undefined} data-theme={themePref} data-motion={w.motion}>
        <header>
          <div className="brand-mark">
            <span />
            <span />
            <span />
          </div>
          <strong>
            TK <span>Prompt Canvas</span>
          </strong>
          <div className="title-project">
            <i />
            <input
              aria-label="项目名称"
              value={p.name}
              onChange={(e) => {
                if (e.target.value)
                  useStore
                    .getState()
                    .command({ kind: "rename", name: e.target.value });
              }}
            />
            <span className={"save-indicator " + state}>
              {state === "saved" ? (
                <Check size={11} />
              ) : state === "saving" ? (
                <LoaderCircle size={11} />
              ) : (
                <span className="status-dot" />
              )}
              {state === "saved"
                ? "已保存"
                : state === "error"
                  ? "保存失败"
                  : state === "saving"
                    ? "保存中"
                    : "待保存"}
            </span>
          </div>
          <div className="window-controls">
            <button
              aria-label="最小化"
              onClick={() => window.desktop.windowAction("minimize")}
            >
              <Minus size={15} />
            </button>
            <button
              aria-label="最大化"
              onClick={() => window.desktop.windowAction("maximize")}
            >
              <Square size={13} />
            </button>
            <button
              aria-label="关闭"
              onClick={() => window.desktop.windowAction("close")}
            >
              <X size={16} />
            </button>
          </div>
        </header>
        <div className="main-toolbar">
          <div className="toolbar-group">
            <IconButton label="新建项目" onClick={() => void newProject()}>
              <Plus size={17} />
            </IconButton>
            <IconButton label="打开项目 Ctrl O" onClick={() => void open()}>
              <FolderOpen size={17} />
            </IconButton>
            <IconButton label="保存项目 Ctrl S" onClick={() => void save()}>
              <Save size={16} />
            </IconButton>
          </div>
          <i className="toolbar-divider" />
          <div className="toolbar-group">
            <IconButton
              label="撤销 Ctrl Z"
              disabled={!past}
              onClick={() => useStore.getState().undo()}
            >
              <Undo2 size={16} />
            </IconButton>
            <IconButton
              label="重做 Ctrl Shift Z"
              disabled={!future}
              onClick={() => useStore.getState().redo()}
            >
              <Redo2 size={16} />
            </IconButton>
          </div>
          <i className="toolbar-divider" />
          <div className="workspace-mode" role="group" aria-label="工作台视图">
            <button aria-pressed={workflowView&&workflowMode==="puzzle"} onClick={()=>{setWorkflowMode("puzzle");switchView("workflow")}}>拼图工作台</button>
            <button aria-pressed={workflowView&&workflowMode==="nodes"} onClick={()=>{setWorkflowMode("nodes");switchView("workflow")}}>节点连线</button>
            <button
              aria-pressed={!workflowView}
              onClick={() => switchView("layout")}
            >
              场景排版
            </button>
          </div>
          {!workflowView && (
            <>
              <button
                className="split-trigger"
                aria-label="切割图片"
                disabled={!canSplit}
                onClick={() => single && setSplitId(single.id)}
              >
                <Scissors size={15} />
                切割
              </button>
              <IconButton
                label="重组碎片"
                disabled={!splitRecord}
                onClick={() => {
                  if (splitRecord)
                    useStore
                      .getState()
                      .command({ kind: "reassemble", splitId: splitRecord });
                }}
              >
                <Combine size={16} />
              </IconButton>
            </>
          )}
          <div className="toolbar-right">
            {!workflowView && (
              <>
                <div className="grid-control">
                  <button
                    aria-label="网格吸附"
                    aria-pressed={w.gridSnap}
                    className={w.gridSnap ? "active" : ""}
                    title="切换网格吸附"
                    onClick={() =>
                      useStore.getState().workspace({
                        gridSnap: !w.gridSnap,
                        gridVisible: !w.gridSnap || w.gridVisible,
                      })
                    }
                  >
                    <Grid3X3 size={15} />
                    <span>{w.gridSize}</span>
                  </button>
                  <button
                    aria-label="网格与吸附设置"
                    title="网格间距与吸附设置"
                    onClick={() => setGridSettings(true)}
                  >
                    <ChevronDown size={12} />
                  </button>
                </div>
                <IconButton
                  label="三分参考线"
                  active={w.grid}
                  onClick={() =>
                    useStore.getState().workspace({ grid: !w.grid })
                  }
                >
                  <Grid2X2 size={16} />
                </IconButton>
                <IconButton
                  label="对象吸附 Alt 临时关闭"
                  active={w.snap}
                  onClick={() =>
                    useStore.getState().workspace({ snap: !w.snap })
                  }
                >
                  <Magnet size={16} />
                </IconButton>
                <i className="toolbar-divider" />
              </>
            )}
            <IconButton
              label="切换左侧资源区"
              active={!!w.left}
              onClick={toggleLeft}
            >
              {w.left ? (
                <PanelLeftClose size={16} />
              ) : (
                <PanelLeftOpen size={16} />
              )}
            </IconButton>
            {!workflowView && (
              <>
                <IconButton
                  label="切换属性区"
                  active={!!w.right}
                  onClick={() =>
                    useStore.getState().workspace({ right: w.right ? 0 : 292 })
                  }
                >
                  {w.right ? (
                    <PanelRightClose size={16} />
                  ) : (
                    <PanelRightOpen size={16} />
                  )}
                </IconButton>
                <IconButton
                  label="切换图层侧栏"
                  active={!!w.layers}
                  onClick={() =>
                    useStore
                      .getState()
                      .workspace({ layers: w.layers ? 0 : 200 })
                  }
                >
                  <Layers3 size={16} />
                </IconButton>
                <IconButton
                  label="切换提示词面板"
                  active={!!w.dock}
                  onClick={() =>
                    useStore.getState().workspace({ dock: w.dock ? 0 : 260 })
                  }
                >
                  {w.dock ? (
                    <PanelBottomClose size={16} />
                  ) : (
                    <PanelBottomOpen size={16} />
                  )}
                </IconButton>
              </>
            )}
            {studio && <IconButton label="提示词历史 (Alt+H)" onClick={() => openHistory()}><PromptClock size={17}/></IconButton>}
            <IconButton label="工作区设置" onClick={() => setSettings(true)}>
              <Settings2 size={17} />
            </IconButton>
            <IconButton
              label="生成工作室与 LoRA"
              onClick={() => {
                setGenerationTab("loras");
                setGenerationOpen(true);
              }}
            >
              <Layers3 size={17} />
            </IconButton>
            <IconButton label="AI 描述助手" onClick={() => setAiOpen(true)}>
              <Sparkles size={17} />
            </IconButton>
            <IconButton
              label="Agent 计划与审核"
              onClick={() => {
                setAgentPlan("");
                setAgentOpen(true);
              }}
            >
              <Bot size={17} />
            </IconButton>
            {!workflowView && (
              <button
                className="export-button"
                disabled={busy}
                onClick={() => void exportOutput()}
              >
                <Download size={14} />
                导出 PNG
              </button>
            )}
          </div>
        </div>
        {loadFailed && (
          <div className="load-failure" role="alert">
            恢复失败，自动保存已暂停，磁盘原件保留。请检查数据目录权限后重启，或使用其他数据目录。
          </div>
        )}
        <div className="editor-body">
          <div className="editor-main">
            {(!!w.left || studio) && (
              <>
                <div style={{width:studio?"var(--drawer-preview, "+w.left+"px)":w.left}} className="side-container">
                  {!!w.left && <Library
                    selectedGraphId={
                      workflowView && liveGraphSelection.length === 1
                        ? liveGraphSelection[0]
                        : undefined
                    }
                  />}
                </div>
                {studio ? !!w.left && <DrawerGrip axis="x" size={w.left} min={150} max={500} reset={296} commit={resizeLeft}/> : <Resizer
                  axis="x"
                  label="调整资源区宽度"
                  onDelta={(d) => {
                    const s = useStore.getState();
                    s.workspace({
                      left: Math.max(
                        180,
                        Math.min(500, s.project.workspace.left + d),
                      ),
                    });
                  }}
                />}
              </>
            )}
            {workflowView ? (
              <GraphCanvas
                key={p.id}
                selection={workflowSelection}
                onSelection={setWorkflowSelection}
                instructionInput={instructionInput}
              />
            ) : (
              <Canvas />
            )}
            {!workflowView && !!w.right && (
              <>
                <Resizer
                  axis="x"
                  label="调整属性区宽度"
                  onDelta={(d) => {
                    const s = useStore.getState();
                    s.workspace({
                      right: Math.max(
                        250,
                        Math.min(450, s.project.workspace.right - d),
                      ),
                    });
                  }}
                />
                <div className="side-container" style={{ width: w.right }}>
                  <Inspector />
                </div>
              </>
            )}
            {!workflowView && !!w.layers && (
              <>
                <Resizer
                  axis="x"
                  label="调整图层区宽度"
                  onDelta={(d) => {
                    const s = useStore.getState();
                    s.workspace({
                      layers: Math.max(
                        160,
                        Math.min(400, s.project.workspace.layers - d),
                      ),
                    });
                  }}
                />
                <aside
                  className="layer-sidebar panel"
                  style={{ width: w.layers }}
                  aria-label="独立图层侧栏"
                >
                  <div className="panel-heading">
                    <span>图层与身份</span>
                    <button
                      aria-label="收起图层侧栏"
                      onClick={() =>
                        useStore.getState().workspace({ layers: 0 })
                      }
                    >
                      <X size={13} />
                    </button>
                  </div>
                  <LayerBrowser />
                </aside>
              </>
            )}
          </div>
          {!workflowView && !!w.dock && (
            <>
              <Resizer
                axis="y"
                label="调整提示词面板高度"
                onDelta={(d) => {
                  const s = useStore.getState();
                  s.workspace({
                    dock: Math.max(
                      240,
                      Math.min(450, s.project.workspace.dock - d),
                    ),
                  });
                }}
              />
            </>
          )}
          {!workflowView && (
            <div
              style={{ height: w.dock ? Math.max(240, w.dock) : 44 }}
              className="dock-container"
            >
              <PromptDock
                onAiSettings={() => setAiOpen(true)}
                onGeneration={() => {
                  setGenerationTab("workflow");
                  setGenerationOpen(true);
                }}
                onAgentReview={(id) => {
                  setAgentPlan(id);
                  setAgentOpen(true);
                }}
              />
            </div>
          )}
        </div>
        <footer className="statusbar">
          <span>
            <span className="status-dot" />
            本地工作区
          </span>
          <i />
          <span>
            {workflowView
              ? `${p.promptGraph.nodes.length} 张卡片`
              : `${p.nodes.length} 个对象`}
          </span>
          {!workflowView && (
            <span>{selected ? `${selected} 个选中` : "未选择对象"}</span>
          )}
          <div className="statusbar-right">
            {!workflowView && w.gridSnap && (
              <span className="grid-status">网格吸附 {w.gridSize} px</span>
            )}
            <span>{workflowView ? "Ctrl + 拖动框选" : "Space 平移"}</span>
            <span>
              {workflowView && workflowMode==="puzzle"?"拖动素材到栏目":(workflowView ? "滚轮缩放 · 中键拖动平移" : "Ctrl 滚轮缩放 · 中键拖动平移")}
            </span>
            <i />
            {!workflowView && (
              <span>
                {p.canvas.width} × {p.canvas.height} px
              </span>
            )}
            <ReleaseNotes version={__APP_VERSION__} />
          </div>
        </footer>
        {(!ready || busy) && (
          <div className="startup">
            <LoaderCircle size={20} />
            <span>{ready ? "正在处理本地文件…" : "正在恢复本地工作区…"}</span>
          </div>
        )}
        <AnimatePresence>
          {toast && (
            <motion.div
              className="toast"
              role="status"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
            >
              <span>{toast}</span>
 {undoProject===p&&<button onClick={()=>{const s=useStore.getState();if(s.toastUndoProject===s.project){s.undo();s.notify("")}}}>撤销这一步</button>}
              <button
                aria-label="关闭提示"
                onClick={() => useStore.getState().notify("")}
              >
                <X size={14} />
              </button>
            </motion.div>
          )}
        </AnimatePresence>
        {settings && (
          <Settings
            theme={themePref}
            onThemeChange={applyTheme}
            onClose={() => setSettings(false)}
          />
        )}{" "}
        {generationOpen && (
          <GenerationStudio
            initialTab={generationTab}
            onClose={() => setGenerationOpen(false)}
          />
        )}
        {aiOpen && <AiStudio onClose={() => setAiOpen(false)} />}
        {agentOpen && (
          <AgentStudio
            initialId={agentPlan}
            onClose={() => setAgentOpen(false)}
          />
        )}
        {gridSettings && (
          <GridSettings onClose={() => setGridSettings(false)} />
        )}{" "}
        {splitId && (
          <SplitDialog nodeId={splitId} onClose={() => setSplitId(null)} />
        )}
      </main>
    </MotionConfig>
  );
}
