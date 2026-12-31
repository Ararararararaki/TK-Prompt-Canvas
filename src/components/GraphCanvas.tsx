import {mainTagSource} from "../../shared/prompt-graph";
import { characterLabel } from "../../shared/character-localization";
import { openHistory, type HistoryView } from "./PromptHistory";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type {
  Dispatch,
  DragEvent,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  RefObject,
  SetStateAction,
} from "react";
import GraphCardMenu from "./GraphCardMenu";
import GraphResolution from "./GraphResolution";
import GraphGeneration from "./GraphGeneration";
import GraphModelOutput from "./GraphModelOutput";
import { Dialog } from "./Controls";
import ImagePreview from "./ImagePreview";
import CharacterLookup from "./CharacterLookup";
import GraphPromptSettings from "./GraphPromptSettings";
import GraphInstructionPresets from "./GraphInstructionPresets";
import GraphNodePresetSave from "./GraphNodePresetSave";
import GraphSourcePicker from "./GraphSourcePicker";
import ToolkitGallery from "./ToolkitGallery";
import QuickImagePrompt, { type QuickImageRequest } from "./QuickImagePrompt";
import {displayName} from "./StudioTools";
import GraphPuzzleStage from "./GraphPuzzleStage";
import GraphInputSwitch from "./GraphInputSwitch";
import WdFilterEditor from "./WdFilterEditor";
import { ImageTagSourceControl } from "./StageTagFilter";
import { TagSourceEvidence } from "./TagSourceEvidence";
import { roleLabels, roleHelp } from "./graph-roles";
import {
  Archive,
  ArrowDown,
  ArrowUp,
  CircleAlert,
  Copy,
  Focus,
  GitBranch,
  ImagePlus,
  Eye,
  EyeOff,
  Expand,
  LayoutGrid,
  Images,
  Link2,
  LoaderCircle,
  Maximize,
  Minus,
  Plus,
  Sparkles,
  UserRound,
  X,
} from "lucide-react";
import { useStore } from "../core/store";
import { useAi } from "../core/ai";
import { ensurePuzzleImageBoard } from "../core/graph-puzzle";
import {
  promoteGraphPromptDefaults,
  resolveGraphPromptOptions,
} from "../core/graph-prompt-prefs";
import { usePuzzleBus, useWorkbenchMode } from "../core/workbench-drop";
import {
  addGraphNodePreset,
  graphNodePresetMime,
} from "../core/graph-node-presets";
import {
  commitGraphInstruction,
  connectGraphNodes,
  disconnectGraphNodes,
  runPromptGraph,
  setGraphReplacementIdentity,
  updatePromptGraph,
  usePromptGraphRun,
} from "../core/prompt-graph";
import {
  addGraphImageReferences,
  addGraphTextReference,
  graphImageEntryEvent,
  graphInsertionPoint,
  initialGraphViewport,
  requestGraphImageReferences,
  type GraphImageEntry,
} from "../core/workbench-view";
import {
  importImages,
  isPartialCrop,
  locateAssetInLibrary,
  paste,
  placeCharacter,
  placeObject,
  readDraggedAssetIds,
  saveAssetsToLibrary,
  saveNodeImageToLibrary,
} from "../core/actions";
import { useAssetPreferences } from "../core/asset-preferences";
import { importDroppedImages } from "../core/image-drop";
import {
  createGraphNode,
  enabledGraphInputs,
  edgeMuted,
  inputMuted,
  graphReplacementWiring,
  graphCardDimensions,
  graphCardSize,
  graphGallerySize,
  graphInputs,
  graphNodeStatus,
  usesLocalTagOutput,
  graphNodeText,
  graphOutputSize,
  graphTask,
  graphReplacementInputs,
  graphConnectionProblem,
  isGraphImage,
  isGenerationNode,
  graphRoles,
  type GraphRole,
  type PromptGraph,
  type PromptGraphKind,
  type PromptGraphNode,
} from "../../shared/prompt-graph";
import {
  isLibraryAsset,
  type Asset,
  type CharacterReference,
  type Viewport,
} from "../../shared/model";
import type { Point } from "../../shared/scene/geometry";
import type { WorkflowListEntry } from "../../shared/workflows";

const labels: Record<PromptGraphKind, string> = {
  reference: "引用",
  transform: "处理",
  combine: "组合",
  output: "输出",
};
function inputPurpose(
  graph: PromptGraph,
  node: PromptGraphNode,
  id: string,
  index: number,
  source?: PromptGraphNode,
) {
  if (source?.disabled) return "已停用";
  const edge = graph.edges.find((e) => e.to === node.id && e.from === id);
  if (edge && edgeMuted(graph, edge)) return "已暂停";
  if (isGenerationNode(node) && isGraphImage(source)) return "原图";
  const replacement = graphReplacementInputs(graph, node);
  if (id === replacement?.anchor?.id)
    return isGraphImage(source) ? "原图" : "原始构图";
  const person =
    replacement?.identities.findIndex((item) => item.id === id) ?? -1;
  if (person >= 0)
    return replacement!.identities.length > 1
      ? `新人物 ${person + 1}`
      : "新人物";
  if (replacement) return "补充参考";
  return `来源 ${index + 1}`;
}

function changeNode(
  id: string,
  update: (node: PromptGraphNode) => PromptGraphNode,
) {
  return updatePromptGraph((graph) => ({
    ...graph,
    nodes: graph.nodes.map((node) => (node.id === id ? update(node) : node)),
  }));
}

function referenceImage(
  node: PromptGraphNode,
  asset: Asset | undefined,
  onPreview: (asset: Asset) => void,
) {
  if (node.kind !== "reference" || node.source.kind !== "image") return null;
  const crop = node.source.crop ?? asset?.metadata?.crop;
  const [x, y, w, h] = crop ?? [0, 0, 1, 1];
  const ratio = ((asset?.width ?? 1) * w) / ((asset?.height ?? 1) * h);
  const src = "tkasset://image/" + node.source.assetId;
  return (
    <button
      type="button"
      className="graph-image"
      aria-label={"放大查看 " + node.label}
      title="放大查看原图"
      disabled={!asset}
      onClick={(event) => {
        event.stopPropagation();
        if (asset) onPreview(asset);
      }}
    >
      {crop ? (
        <span
          className="graph-image-crop"
          style={{
            width: `min(100cqw, calc(100cqh * ${ratio}))`,
            aspectRatio: ratio,
          }}
        >
          <img
            src={src}
            alt={node.label}
            draggable={false}
            style={{
              width: 100 / w + "%",
              height: 100 / h + "%",
              left: (-x * 100) / w + "%",
              top: (-y * 100) / h + "%",
              position: "absolute",
              objectFit: "fill",
            }}
          />
        </span>
      ) : (
        <img src={src} alt={node.label} draggable={false} />
      )}
      <span className="graph-image-expand">
        <Expand size={14} />
      </span>
    </button>
  );
}

function Field({
  name,
  initial,
  placeholder,
  commit,
  limit = 10000,
}: {
  name: string;
  initial: string;
  placeholder?: string;
  limit?: number;
  commit: (value: string) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <textarea
      aria-label={name}
      value={value}
      maxLength={limit}
      placeholder={placeholder}
      onChange={(e) => setValue(e.currentTarget.value)}
      onBlur={() => {
        if (value !== initial) commit(value);
      }}
    />
  );
}

function ReplacementPicker({
  target,
  replacement,
}: {
  target: PromptGraphNode;
  replacement: NonNullable<ReturnType<typeof graphReplacementInputs>>;
}) {
  const project = useStore((s) => s.project),
    graph = project.promptGraph;
  const anchorId = replacement.anchor?.id;
  const { connected, candidates } = useMemo(() => {
    const connected = graphInputs(graph, target.id);
    const candidates = graph.nodes.filter(
      (source) =>
        source.id !== target.id &&
        source.id !== anchorId &&
        source.kind !== "output" &&
        !source.disabled &&
        (connected.includes(source.id) ||
          !graphConnectionProblem(graph, source.id, target.id)),
    );
    return { connected, candidates };
  }, [graph, target.id, anchorId]);
  function apply(character: CharacterReference) {
    const existing = graph.nodes.find(
      (node) =>
        !node.disabled &&
        node.kind === "reference" &&
        node.source.kind === "character" &&
        node.source.character.id === character.id,
    );
    const { x, y } = graphInsertionPoint(project, graph.nodes, {
      x: target.x - 342,
      y: target.y + 282,
    });
    const reference = existing ?? {
      ...createGraphNode("reference", x, y),
      label: character.name,
      source: { kind: "character" as const, character },
    };
    setGraphReplacementIdentity(target.id, reference);
  }
  return (
    <section className="graph-inputs">
      <strong>换成谁</strong>
      <GraphSourcePicker
        label="选择新人物来源"
        placeholder="搜索画布上的人物、文字或参考图…"
        nodes={candidates}
        connected={connected}
        unavailable={replacement.identities.map(({ id }) => id)}
        onChoose={(source) => setGraphReplacementIdentity(target.id, source)}
      />
      <CharacterLookup onChoose={apply} />
      {replacement.problem && <small>{replacement.problem}</small>}
    </section>
  );
}

function GraphDetails({
  studio,
  node,
  templates,
  setTemplates,
  close,
  runCard,
  instructionInput,
  commitDraft,
  onGenerate,
  onLocate,
  onPreview,
  onViewFailure,
}: {
  studio: boolean;
  node: PromptGraphNode;
  templates: WorkflowListEntry[];
  setTemplates: (templates: WorkflowListEntry[]) => void;
  close: () => void;
  runCard: (id: string, force?: boolean) => void;
  instructionInput: RefObject<HTMLTextAreaElement | null>;
  commitDraft: () => boolean;
  onGenerate: (id: string) => void;
  onLocate: (node: PromptGraphNode) => void;
  onPreview: (asset: Asset) => void;
  onViewFailure: () => void;
}) {
  const project = useStore((s) => s.project);
  const graph = project.promptGraph;
  const direct = graphReplacementInputs(graph, node);
  const wiring = graphReplacementWiring(graph, node);
  const run = usePromptGraphRun((s) => s.statuses[node.id]);
  const failure = node.kind === "reference" ? undefined : node.lastFailure;
  const status = graphNodeStatus(project, node.id);
  const historical =
    isGenerationNode(node) &&
    templates.some((item) => item.id === node.workflowId && item.historical);
  const upstream = graphInputs(graph, node.id);
  const generation = isGenerationNode(node);
  const candidates = useMemo(
    () =>
      graph.nodes.filter(
        (other) =>
          other.id !== node.id &&
          (other.kind !== "output" ||
            (generation && !isGenerationNode(other))) &&
          !(isGraphImage(other) && node.kind === "output" && !generation),
      ),
    [graph, node.id, node.kind, generation],
  );
  const savedInstruction =
    node.kind === "transform" || node.kind === "combine"
      ? node.instruction
      : "";
  const [draft, setDraft] = useState({
    saved: savedInstruction,
    text: savedInstruction,
  });
  if (draft.saved !== savedInstruction)
    setDraft({ saved: savedInstruction, text: savedInstruction });
  const editInstruction = (text: string) =>
    setDraft({ saved: savedInstruction, text });
  const commitInstruction = (text: string) => {
    if (useStore.getState().project.id === project.id)
      commitGraphInstruction(node.id, text);
  };
  const result =
    node.kind === "reference"
      ? ""
      : node.manual ||
        graphNodeText(project, node.id) ||
        node.result?.text ||
        "";
  const moveSource = (index: number, delta: number) => {
    const first = upstream[index],
      second = upstream[index + delta];
    updatePromptGraph((state) => {
      const edges = [...state.edges];
      const a = edges.findIndex(
        (edge) => edge.to === node.id && edge.from === first,
      );
      const b = edges.findIndex(
        (edge) => edge.to === node.id && edge.from === second,
      );
      if (a === -1 || b === -1) return state;
      [edges[a], edges[b]] = [edges[b], edges[a]];
      return { ...state, edges };
    });
  };
  const setSize = (width: number, height: number) => {
    if (
      [width, height].every(
        (value) => Number.isInteger(value) && value >= 64 && value <= 16384,
      )
    )
      changeNode(node.id, (item) =>
        item.kind === "output" ? { ...item, width, height } : item,
      );
  };
  return (
    <aside className="graph-details" aria-label="卡片详情">
      <div className={studio?"graph-details-title ph-head":"graph-details-title"}>
        {studio && <><button aria-pressed="true">组合设置</button><button onClick={()=>openHistory({tab:"当前主图",onlyGroup:true})}>提示词历史</button></>}
        {!studio && <strong>
          {direct
            ? "换人物"
            : isGenerationNode(node)
              ? "生图"
              : labels[node.kind]}
        </strong>}
        <button aria-label="关闭卡片详情" onClick={close}>
          <X size={16} />
        </button>
      </div>
      <label>
        名称
        <input
          key={node.label}
          aria-label="卡片名称"
          defaultValue={node.label}
          maxLength={200}
          onBlur={(e) => {
            const label = e.currentTarget.value.trim();
            if (label && label !== node.label)
              changeNode(node.id, (item) => ({ ...item, label }));
          }}
        />
      </label>
      {node.kind === "reference" &&
        !node.gallery &&
        node.source.kind === "text" && (
          <label>
            引用文字
            <Field
              key={node.source.text}
              name="引用文字"
              initial={node.source.text}
              limit={20000}
              commit={(text) =>
                changeNode(node.id, (item) =>
                  item.kind === "reference"
                    ? { ...item, source: { kind: "text", text } }
                    : item,
                )
              }
            />
          </label>
        )}
      {node.kind === "reference" &&
        node.source.kind === "image" &&
        (() => {
          const refAsset = project.assets.find(
            (asset) =>
              node.source.kind === "image" && asset.id === node.source.assetId,
          );
          const inLib = !!refAsset && isLibraryAsset(refAsset);
          const cropped = isPartialCrop(node.source.crop);
          return (
            <>
              {referenceImage(node, refAsset, onPreview)}
              {refAsset && (
                <div className="graph-asset-bar">
                  {inLib ? (
                    <>
                      <span className="graph-asset-status">已在项目素材</span>
                      <button
                        type="button"
                        className="graph-button"
                        onClick={() => locateAssetInLibrary(refAsset.id)}
                      >
                        <Focus size={13} /> 在素材中定位
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="graph-button graph-primary"
                      onClick={() => saveAssetsToLibrary([refAsset.id])}
                    >
                      <Archive size={13} /> 存入项目素材
                    </button>
                  )}
                  {cropped && (
                    <button
                      type="button"
                      className="graph-button"
                      onClick={() =>
                        void saveNodeImageToLibrary(refAsset.id, {
                          crop:
                            node.source.kind === "image"
                              ? node.source.crop
                              : undefined,
                          name: node.label,
                        })
                      }
                    >
                      裁切存为素材
                    </button>
                  )}
                </div>
              )}
            </>
          );
        })()}
      {node.kind === "reference" && node.source.kind === "character" && (
        <div className="graph-character">
          <strong>{characterLabel(node.source.character)}</strong>
          <span>{node.source.character.trigger}</span>
        </div>
      )}
      {node.kind !== "reference" && (
        <>
          {!studio && direct && (
            <section className="graph-original">
              <strong title={roleHelp.replacement}>
                原始构图 · {direct.anchor?.label ?? "接入图片或提示词"}
              </strong>
            </section>
          )}
          {!studio && direct && <ReplacementPicker target={node} replacement={direct} />}
          {!studio&&(node.kind==="transform"||node.kind==="combine")&&<div className="stage-composition-options"><ImageTagSourceControl groupId={node.id} compact/></div>}
          {(node.kind === "transform" || node.kind === "combine") && (
            <GraphPromptSettings
              options={resolveGraphPromptOptions(node.promptOptions)}
              fallbackSize={graphOutputSize(project, node, false)}
              onChange={(promptOptions) => {
                // 改的如果是一个「跟随项目默认」的节点，这次选择就是新的记忆：
                // 同步写回项目默认，下一张主图 / 下一个方案组打开时还是它。
                const followingDefaults = !node.promptOptions;
                changeNode(node.id, (item) =>
                  item.kind === "transform" || item.kind === "combine"
                    ? { ...item, promptOptions }
                    : item,
                );
                if (followingDefaults)
                  promoteGraphPromptDefaults(promptOptions);
              }}
              onReset={
                node.promptOptions
                  ? () =>
                      changeNode(node.id, (item) =>
                        item.kind === "transform" || item.kind === "combine"
                          ? { ...item, promptOptions: undefined }
                          : item,
                      )
                  : undefined
              }
            />
          )}
          {!studio && direct && (
            <button
              className="graph-button graph-primary"
              disabled={
                node.disabled || (!!direct.problem&&!usesLocalTagOutput(project,node)) || run?.state === "running"
              }
              title={usesLocalTagOutput(project,node)?undefined:direct.problem??undefined}
              onClick={() => runCard(node.id, true)}
            >
              {run?.state === "running" ? (
                <LoaderCircle size={14} className="graph-spin" />
              ) : (
                <Sparkles size={14} />
              )}
              {run?.state === "running" ? "正在生成换人词" : "生成换人提示词"}
            </button>
          )}
          {!studio&&(node.kind==="transform"||node.kind==="combine")&&mainTagSource(project.promptGraph,node)!=="imported"&&usesLocalTagOutput(project,node)&&
            <WdFilterEditor key={node.id} value={node.wdFilter} change={wdFilter=>changeNode(node.id,item=>item.kind==="combine"||item.kind==="transform"?{...item,wdFilter}:item)}/>}
          {!studio && <section className="graph-inputs">
            <strong>从这些卡片接收内容</strong>
            {upstream.map((id, index) => {
              const source = graph.nodes.find((item) => item.id === id);
              if (!source) return null;
              const purpose = inputPurpose(graph, node, id, index, source);
              const person = wiring?.identities.some((item) => item.id === id);
              const edge = graph.edges.find((e) => e.from === id && e.to === node.id);
              const target = edge?.replaceTarget ?? "";
              const canPause = edge && (node.kind === "transform" || node.kind === "combine") &&
                id !== wiring?.anchor?.id &&
                (edge.muted || edge.purpose || edge.slot || person || !isGraphImage(source));
              return (
                <div key={id}>
                  <div className="graph-input" data-paused={!!edge && edgeMuted(graph, edge)}>
                    <button
                      className="graph-input-name"
                      title={purpose + " · " + source.label}
                      onClick={() => onLocate(source)}
                    >
                      {(direct || edge?.muted) && `${purpose} · `}
                      {studio?displayName(source.label):source.label}
                    </button>
                    {canPause && (
                      <GraphInputSwitch
                        edge={edge}
                        label={"来源 " + source.label}
                        blocked={source.disabled ? "来源节点已停用" :
                          !inputMuted(graph, edge) && edgeMuted(graph, edge) ? "栏目或绑定角色未启用" : undefined}
                      />
                    )}
                    {direct && id !== direct.anchor?.id && !source.disabled && (
                      <button
                        type="button"
                        aria-label={
                          (person ? "改为补充参考 " : "用作新人物 ") +
                          source.label
                        }
                        title={person ? "改为补充参考" : "用作新人物"}
                        aria-pressed={!!person}
                        onClick={() =>
                          setGraphReplacementIdentity(node.id, source, !person)
                        }
                      >
                        <UserRound size={13} />
                      </button>
                    )}
                    <button
                      aria-label="前移来源"
                      disabled={!index}
                      onClick={() => moveSource(index, -1)}
                    >
                      <ArrowUp size={13} />
                    </button>
                    <button
                      aria-label="后移来源"
                      disabled={index === upstream.length - 1}
                      onClick={() => moveSource(index, 1)}
                    >
                      <ArrowDown size={13} />
                    </button>
                    <button
                      aria-label={"断开 " + source.label}
                      onClick={() => disconnectGraphNodes(id, node.id)}
                    >
                      <X size={13} />
                    </button>
                  </div>
                  {person && (
                    <input
                      key={target}
                      aria-label={"替换原图里的谁 · " + source.label}
                      title="可填原图中人物的位置、衣着或其他可见特征。留空时按画面顺序对应。"
                      placeholder="可选，替换原图里的谁"
                      defaultValue={target}
                      maxLength={200}
                      onBlur={(event) => {
                        const replaceTarget =
                          event.currentTarget.value.trim() || undefined;
                        if ((replaceTarget ?? "") === target) return;
                        updatePromptGraph((state) => ({
                          ...state,
                          edges: state.edges.map((edge) =>
                            edge.from === id && edge.to === node.id
                              ? { ...edge, replaceTarget,point:undefined }
                              : edge,
                          ),
                        }));
                      }}
                    />
                  )}
                </div>
              );
            })}
            <GraphSourcePicker
              label="选择来源卡片"
              placeholder="搜索来源卡片…"
              nodes={candidates}
              connected={upstream}
              onChoose={(source) => connectGraphNodes(source.id, node.id)}
            />
          </section>}
          {(node.kind === "transform" || node.kind === "combine") && (
            <div className="graph-instruction">
              <div className="graph-prompt-row" style={{justifyContent:"space-between",alignItems:"center"}}>
                <label>{studio?"默认要求":direct ? "额外修改" : "本步要求"}</label>
                <label className="graph-prompt-toggle" title="关闭仅暂停默认要求，文本和预设保留；本次要求仍生效。">
                  <input type="checkbox" aria-label="启用默认要求" checked={node.instructionEnabled!==false}
                    onChange={e=>{
                      if(!commitDraft())return;
                      const instructionEnabled=e.target.checked?undefined:false;
                      changeNode(node.id,item=>item.kind==="combine"||item.kind==="transform"?{...item,instructionEnabled}:item);
                    }} />
                  启用
                </label>
              </div>
              <GraphInstructionPresets
                inputRef={instructionInput}
                name={direct ? "额外修改" : "本步要求"}
                value={draft.text}
                placeholder={
                  node.kind === "combine"
                    ? "选填。说明哪些来源优先、哪些细节要保留"
                    : direct
                      ? "选填。保持原图，除非这里写了要改的内容"
                      : "选填。例如只提取外套，忽略人物和背景"
                }
                onChange={editInstruction}
                onBlur={commitInstruction}
                onApply={(text) => {
                  editInstruction(text);
                  commitInstruction(text);
                }}
              />
              {!studio && <label>本次要求（仅当前方案）<textarea maxLength={10000} value={node.taskNote??""} onChange={e=>{const taskNote=e.target.value; changeNode(node.id,item=>item.kind==="combine"||item.kind==="transform"?{...item,taskNote}:item)}}/></label>}
              <GraphNodePresetSave
                nodeId={node.id}
                commitDraft={commitDraft}
                instructionName={direct ? "额外修改" : "本步要求"}
              />
            </div>
          )}
          {node.kind === "output" && !historical && (
            <GraphResolution
              label="输出"
              size={node}
              update={({ width, height }) => setSize(width, height)}
            />
          )}
          {isGenerationNode(node) ? (
            <GraphGeneration
              node={node}
              templates={templates}
              setTemplates={setTemplates}
              onUpdate={(update) =>
                changeNode(node.id, (item) =>
                  isGenerationNode(item) ? update(item) : item,
                )
              }
            />
          ) : (
            <>
              {!studio && <>
              <label>
                {node.manual
                  ? "结果 · 手动锁定"
                  : failure && status === "ready"
                    ? "结果 · 上次编译成功"
                  : status === "stale"
                    ? "结果 · 等待更新"
                    : "结果"}
                <Field
                  key={result}
                  name="编辑结果"
                  initial={result}
                  limit={Number.MAX_SAFE_INTEGER}
                  placeholder="运行后显示。也可以直接写入结果"
                  commit={(manual) =>
                    changeNode(node.id, (item) =>
                      item.kind === "reference"
                        ? item
                        : { ...item, manual: manual.trim() || undefined },
                    )
                  }
                />
              </label>
              {node.manual && (
                <button
                  className="graph-button"
                  onClick={() =>
                    changeNode(node.id, (item) =>
                      item.kind === "reference"
                        ? item
                        : { ...item, manual: undefined },
                    )
                  }
                >
                  恢复自动结果
                </button>
              )}
              </>}
              {!node.manual &&
                status === "ready" &&
                !!node.result?.wd14?.length && (
                  <TagSourceEvidence sources={node.result.wd14} tokenInfo={node.result.tokenInfo}
                    displayName={(source,index)=>project.assets.find(a=>a.id===source.assetId)?.name??"来源图 "+(index+1)}/>
                )}
              {!studio && <>
              {(run?.state === "failed" || (failure && !run)) && (
                <p className="graph-error" role="alert">
                  {run?.error ?? failure?.message}
                </p>
              )}
              <div className="graph-inline">
                {failure && (
                  <button className="graph-button" onClick={onViewFailure}>
                    查看模型原文
                  </button>
                )}
                {!direct && (
                  <button
                    className="graph-button graph-primary"
                    disabled={
                      run?.state === "running" ||
                      (!upstream.length && !node.manual)
                    }
                    onClick={() => runCard(node.id, true)}
                  >
                    {run?.state === "running" ? (
                      <LoaderCircle size={14} className="graph-spin" />
                    ) : (
                      <Sparkles size={14} />
                    )}
                    {run?.state === "running"
                      ? "运行中"
                      : status === "ready"
                        ? "重新运行"
                        : "运行到此卡"}
                  </button>
                )}
                <button
                  className="graph-button"
                  disabled={!graphNodeText(project, node.id)}
                  onClick={() => void copy(node.id)}
                >
                  <Copy size={14} />
                  复制
                </button>
              </div>
              </>}
              <button
                className="graph-button"
                disabled={!upstream.length && !node.manual}
                onClick={() => onGenerate(node.id)}
              >
                送入生图工作流
              </button>
            </>
          )}
        </>
      )}
      <button
        className="graph-delete"
        onClick={() => {
          if (removeGraphCards([node.id])) close();
        }}
      >
        移除卡片
      </button>
    </aside>
  );
}

async function copy(id: string) {
  const state = useStore.getState(),
    text = graphNodeText(state.project, id);
  if (!text) return;
  try {
    await window.desktop.copyText(text);
    state.notify("已复制这张卡片的提示词");
  } catch (error) {
    state.notify(String(error));
  }
}

import {removeGraphCards} from "../core/prompt-graph";
type Gesture = {
  start: Point;
  x: number;
  y: number;
  id?: string;
  resize?: boolean;
  marquee?: boolean;
  group?: string[];
};

function isGraphPanSurface(event: ReactMouseEvent<HTMLDivElement>) {
  const target = event.target as Element;
  return (
    event.currentTarget.contains(target) &&
    !target.closest(
      ".graph-ribbon,.graph-navigation,.graph-link-status,.graph-context-menu,[role=menu],[role=dialog]",
    )
  );
}

function preventGraphMiddleClick(event: ReactMouseEvent<HTMLDivElement>) {
  if (event.button === 1 && isGraphPanSurface(event)) event.preventDefault();
}

function wireEdgePanDelta(pointer: Point, rect: DOMRect, dtMs: number): Point {
  const edgeX = Math.min(64, rect.width * 0.25);
  const edgeY = Math.min(64, rect.height * 0.25);
  const speed = 0.55 * Math.min(48, Math.max(4, dtMs));
  const ramp = (depth: number, edge: number) => {
    const ratio = depth / edge;
    return (ratio <= 1 ? 0.25 + 0.75 * ratio * ratio : Math.min(1.6, ratio)) * speed;
  };
  const axis = (coord: number, min: number, max: number, edge: number) => {
    if (edge <= 0) return 0;
    if (coord < min + edge) return ramp(min + edge - coord, edge);
    if (coord > max - edge) return -ramp(coord - (max - edge), edge);
    return 0;
  };
  return {
    x: axis(pointer.x, rect.left, rect.right, edgeX),
    y: axis(pointer.y, rect.top, rect.bottom, edgeY),
  };
}

export default function GraphCanvas({
  selection,
  onSelection,
  instructionInput,
}: {
  selection: string[];
  onSelection: Dispatch<SetStateAction<string[]>>;
  instructionInput: RefObject<HTMLTextAreaElement | null>;
}) {
  const project = useStore((s) => s.project),
    graph = project.promptGraph;
  const statuses = usePromptGraphRun((s) => s.statuses);
  const [templates, setTemplates] = useState<WorkflowListEntry[]>([]);
  const historicalTemplates = new Set(
    templates.filter((item) => item.historical).map((item) => item.id),
  );
  const canvas = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const dragLink = useRef<{
    id: string;
    side: "in" | "out";
    start: Point;
    pointer: Point;
    moved: boolean;
    viewport: Viewport;
    panned: boolean;
    frame: number;
    lastTime: number;
  } | null>(null);
  useEffect(
    () => () => {
      if (dragLink.current?.frame)
        window.clearInterval(dragLink.current.frame);
    },
    [],
  );
  const [preview, setPreview] = useState<{
    id?: string;
    x: number;
    y: number;
    resize?: boolean;
    group?: string[];
  } | null>(null);
  const [marquee, setMarquee] = useState<{ a: Point; b: Point } | null>(null);
  const [imageEntries, setImageEntries] = useState<GraphImageEntry[]>([]);
  const imageEntry = imageEntries[0];
  const [placement, setPlacement] = useState<{
    sourceId: string;
    at?: Point;
  } | null>(null);
  const [imagePreview, setImagePreview] = useState<Asset | null>(null);
  const [failureNodeId, setFailureNodeId] = useState<string | null>(null);
  const [quickImage, setQuickImage] = useState<QuickImageRequest | null>(null);
  useEffect(() => setQuickImage(null), [project.id]);
  const [link, setLink] = useState<string | null>(null);
  const [linkTarget, setLinkTarget] = useState("");
  const [nextMenu, setNextMenu] = useState<{
    id: string;
    x: number;
    y: number;
    at?: Point;
  } | null>(null);
  const [wireTip, setWireTip] = useState<{
    id: string;
    side: "in" | "out";
    point: Point;
  } | null>(null);
  const selectedIds = graph.nodes
    .filter((node) => selection.includes(node.id))
    .map((node) => node.id);
  const selected = selectedIds.length === 1 ? selectedIds[0] : null;
  function commitDraft() {
    const input = instructionInput.current;
    return !selected || !input || commitGraphInstruction(selected, input.value);
  }
  function setSelection(next: SetStateAction<string[]>) {
    commitDraft();
    onSelection(next);
  }
  function runCard(id: string, force = true) {
    if (commitDraft()) void runPromptGraph(id, force);
  }
  const setSelected = (id: string | null) => setSelection(id ? [id] : []);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(
    null,
  );
  const [canvasMenu, setCanvasMenu] = useState<Point | null>(null);
  const [wireMenu, setWireMenu] = useState<{
    from?: string;
    to: string;
    x: number;
    y: number;
  } | null>(null);
  const [wires, setWires] = useState(true);
  const puzzleGroupId = usePuzzleBus(s=>s.activeGroupId);
  const [historyView, showHistory] = useState<HistoryView>();
  const inspector = useRef<HTMLDivElement>(null);
  const [details, setDetails] = useState(false);
  const workflowMode = useWorkbenchMode((s) => s.workflowMode);
  useEffect(()=>{showHistory(undefined);if(commitDraft()) setDetails(false)},[workflowMode,project.id]);
  useEffect(()=>{
    if(workflowMode!=="puzzle")return;
    function open(e:Event){
      if(!commitDraft())return;
      setDetails(false);
      if(document.activeElement instanceof HTMLTextAreaElement && document.activeElement.matches(".studio-output"))document.activeElement.blur();
      showHistory({... (e as CustomEvent<HistoryView>).detail, request:performance.now()});
    }
    function key(e:KeyboardEvent){
      if(e.altKey&&e.code==="KeyH"&&!e.repeat&&!document.querySelector("dialog[open]")){
        e.preventDefault();openHistory();
      }
    }
    window.addEventListener("tk-prompt-history",open);
    window.addEventListener("keydown",key,true);
    return ()=>{window.removeEventListener("tk-prompt-history",open);window.removeEventListener("keydown",key,true)};
  });
  useEffect(() => {
    let active = true;
    void window.desktop
      .generationWorkflows()
      .then((list) => {
        if (active) setTemplates(list);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [details]);
  const active = graph.nodes.find((node) => node.id === selected);
  const saved = project.workspace.graphViewport ?? initialGraphViewport;
  const viewport =
    preview && !preview.id ? { ...saved, x: preview.x, y: preview.y } : saved;
  const setViewport = (graphViewport: Viewport) =>
    useStore.getState().workspace({ graphViewport });
  const position = (node: PromptGraphNode) =>
    preview?.group?.includes(node.id)
      ? { x: node.x + preview.x, y: node.y + preview.y }
      : preview?.id === node.id && !preview.resize
        ? preview
        : node;
  const dimensions = (node: PromptGraphNode) =>
    preview?.id === node.id && preview.resize
      ? { width: preview.x, height: preview.y }
      : graphCardDimensions(node);
  function toggleDisabled(node: PromptGraphNode) {
    if (
      !changeNode(node.id, (item) => ({
        ...item,
        disabled: item.disabled ? undefined : true,
      }))
    )
      return;
    if (!node.disabled && link === node.id) setLink(null);
    if (!node.disabled) setDetails(false);
  }
  const select = (node: PromptGraphNode) => {
    setSelected(node.id);
    setDetails(true);
  };
  const focusCard = (id: string) =>
    canvas.current
      ?.querySelector<HTMLElement>('[data-card-id="' + CSS.escape(id) + '"]')
      ?.focus({ preventScroll: true });
  useEffect(() => {
    const offer = (event: Event) => {
      const entry = (event as CustomEvent<GraphImageEntry>).detail;
      event.preventDefault();
      if (useWorkbenchMode.getState().workflowMode === "puzzle") {
        for (const asset of entry.assets) {
          ensurePuzzleImageBoard(asset, "free", !!entry.forceLibrary);
        }
        const last = entry.assets.at(-1);
        if (last) {
          usePuzzleBus.getState().dispatchAction({
            payload: { kind: "asset", asset: last },
            intent: "stage",
            label: last.name,
          });
        }
        return;
      }
      setPlacement(null);
      setImageEntries((entries) => [...entries, entry]);
    };
    window.addEventListener(graphImageEntryEvent, offer);
    return () => window.removeEventListener(graphImageEntryEvent, offer);
  }, []);
  useEffect(() => {
    if (!link) return;
    const cancel = (event: KeyboardEvent) => {
      if (event.key === "Escape") setLink(null);
    };
    window.addEventListener("keydown", cancel);
    return () => window.removeEventListener("keydown", cancel);
  }, [link]);

  function fit(nodes: PromptGraphNode[]) {
    if (!canvas.current) return;
    if (!nodes.length) {
      setViewport(initialGraphViewport);
      return;
    }
    const { clientWidth: width, clientHeight: height } = canvas.current;
    const x0 = Math.min(...nodes.map((node) => node.x));
    const y0 = Math.min(...nodes.map((node) => node.y));
    const w =
      Math.max(...nodes.map((node) => node.x + dimensions(node).width)) - x0;
    const h =
      Math.max(...nodes.map((node) => node.y + dimensions(node).height)) - y0;
    const zoom = Math.min(
      1,
      Math.max(0.12, Math.min((width - 100) / w, (height - 152) / h)),
    );
    setViewport({
      x: (width - w * zoom) / 2 - x0 * zoom,
      y: (height - h * zoom) / 2 - y0 * zoom,
      zoom,
    });
  }
  function zoomAt(factor: number, at?: Point) {
    const view = canvas.current;
    if (!view) return;
    const x = at?.x ?? view.clientWidth / 2,
      y = at?.y ?? view.clientHeight / 2;
    const zoom = Math.min(2, Math.max(0.12, saved.zoom * factor)),
      scale = zoom / saved.zoom;
    setViewport({
      x: x - (x - saved.x) * scale,
      y: y - (y - saved.y) * scale,
      zoom,
    });
  }
  function arrange() {
    if (graph.nodes.length < 2) return;
    const levels = new Map<string, number>(),
      rows = new Map<string, number>();
    const depth = (id: string): number => {
      const existing = levels.get(id);
      if (existing !== undefined) return existing;
      const parents = graphInputs(graph, id);
      const value = parents.length ? 1 + Math.max(...parents.map(depth)) : 0;
      levels.set(id, value);
      return value;
    };
    const columns = new Map<number, PromptGraphNode[]>();
    for (const node of graph.nodes) {
      const column = depth(node.id);
      const group = columns.get(column) ?? [];
      group.push(node);
      columns.set(column, group);
    }
    let nextX = 0;
    const layout = [...columns.entries()]
      .sort(([a], [b]) => a - b)
      .flatMap(([, nodes]) => {
        const x = nextX;
        let nextY = 0;
        nextX += Math.max(...nodes.map((node) => dimensions(node).width)) + 72;
        const center = (node: PromptGraphNode) => {
          const parents = graphInputs(graph, node.id);
          return parents.length
            ? parents.reduce(
                (sum, parent) => sum + (rows.get(parent) ?? 0),
                0,
              ) / parents.length
            : 0;
        };
        return nodes
          .sort((a, b) => center(a) - center(b))
          .map((node, index) => {
            rows.set(node.id, index);
            const y = nextY;
            nextY += dimensions(node).height + 34;
            return { ...node, x, y };
          });
      });
    const positions = new Map(layout.map((node) => [node.id, node]));
    updatePromptGraph((state) => ({
      ...state,
      nodes: state.nodes.map((node) => positions.get(node.id) ?? node),
    }));
    fit(layout);
  }
  useEffect(() => {
    const view = canvas.current;
    if (!view) return;
    const wheel = (event: WheelEvent) => {
      if (
        (event.target as HTMLElement).closest(
          ".graph-ribbon,.graph-navigation,.graph-gallery",
        )
      )
        return;
      event.preventDefault();
      const units =
        event.deltaMode === 1
          ? 16
          : event.deltaMode === 2
            ? view.clientHeight
            : 1;
      if (
        (event.shiftKey && !event.ctrlKey && !event.metaKey) ||
        !event.deltaY
      ) {
        setViewport({
          ...saved,
          x: saved.x - (event.deltaX || event.deltaY) * units,
        });
        return;
      }
      const rect = view.getBoundingClientRect();
      zoomAt(Math.exp(-event.deltaY * units * 0.002), {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      });
    };
    view.addEventListener("wheel", wheel, { passive: false });
    const navigate = (event: Event) => {
      const target = (event as CustomEvent<string>).detail;
      if (target === "actual") zoomAt(1 / saved.zoom);
      else if (target === "in" || target === "out")
        zoomAt(target === "in" ? 1.2 : 1 / 1.2);
      else if (target === "selection")
        fit(graph.nodes.filter((node) => selectedIds.includes(node.id)));
      else if (target === "fit" || target === "all") fit(graph.nodes);
    };
    const showReferences = (event: Event) => {
      const ids = (event as CustomEvent<string[]>).detail;
      const references = graph.nodes.filter((node) => ids.includes(node.id));
      if (!references.length) return;
      setSelection(references.map((node) => node.id));
      setDetails(false);
      fit(references);
    };
    window.addEventListener("canvas:navigate", navigate);
    window.addEventListener("canvas:locate-graph-references", showReferences);
    return () => {
      window.removeEventListener(
        "canvas:locate-graph-references",
        showReferences,
      );
      view.removeEventListener("wheel", wheel);
      window.removeEventListener("canvas:navigate", navigate);
    };
  });

  const add = (
    kind: Exclude<PromptGraphKind, "reference"> | "generation",
    source?: PromptGraphNode,
    role?: GraphRole,
    at?: Point,
  ) => {
    const { x, y } =
      at ??
      graphInsertionPoint(
        project,
        graph.nodes,
        source
          ? {
              x: source.x + graphCardDimensions(source).width + 50,
              y: source.y,
            }
          : undefined,
      );
    let node: PromptGraphNode = createGraphNode(
      kind === "generation" ? "output" : kind,
      x,
      y,
    );
    if (kind === "generation" && node.kind === "output") {
      node = {
        ...node,
        ...(source && source.kind !== "reference"
          ? graphOutputSize(project, source)
          : {}),
        label: "生成图片",
        workflowId: project.generation.workflowId,
      };
    }
    if (kind === "transform" && node.kind === "transform" && role)
      node = {
        ...node,
        role,
        label: source
          ? ("处理 · " + source.label).slice(0, 200)
          : labels.transform,
        anchorId:
          role === "replacement" && source && isGraphImage(source)
            ? source.id
            : undefined,
      };
    if (
      updatePromptGraph((state) => ({
        ...state,
        nodes: [...state.nodes, node],
        edges: source
          ? [...state.edges, { from: source.id, to: node.id }]
          : state.edges,
      }))
    ) {
      setLink(null);
      setLinkTarget("");
      if (at) {
        setSelected(node.id);
        requestAnimationFrame(() => focusCard(node.id));
      } else select(node);
    }
  };
  function placeProcessing(source: PromptGraphNode) {
    setLink(null);
    setLinkTarget("");
    setPlacement({ sourceId: source.id });
    canvas.current?.focus({ preventScroll: true });
  }
  function openGeneration(id: string) {
    const source = getNode(id);
    if (!source) return;
    const existing = graph.nodes.find(
      (node) =>
        isGenerationNode(node) && graphInputs(graph, node.id).includes(id),
    );
    if (existing) {
      select(existing);
      requestAnimationFrame(() => fit([source, existing]));
    } else add("generation", source);
  }
  function setRole(
    node: Extract<PromptGraphNode, { kind: "transform" }>,
    role: GraphRole,
  ) {
    const inputs = graphInputs(graph, node.id).map((id) => getNode(id));
    const original = inputs.find(
      (item) =>
        item?.id !== node.identityId && !item?.disabled && isGraphImage(item),
    );
    if (
      changeNode(node.id, (item) =>
        item.kind !== "transform"
          ? item
          : {
              ...item,
              role,
              ...(role === "replacement"
                ? {
                    anchorId: item.anchorId ?? original?.id,
                  }
                : {}),
            },
      )
    )
      select(node);
  }
  function openGallery(at?: Point) {
    const gallery = graph.nodes.find(
      (node) => node.kind === "reference" && node.gallery,
    );
    if (gallery) {
      if (gallery.disabled) toggleDisabled(gallery);
      setSelected(gallery.id);
      setDetails(false);
      fit([{ ...gallery, disabled: false }]);
      requestAnimationFrame(() => focusCard(gallery.id));
      return;
    }
    if (graph.nodes.length >= 500) {
      useStore.getState().notify("工作流最多容纳 500 个节点。");
      return;
    }
    const { x, y } =
      at ??
      graphInsertionPoint(project, graph.nodes, undefined, graphGallerySize);
    const node = {
      ...createGraphNode("reference", x, y),
      label: "多重画廊",
      gallery: true as const,
    };
    if (
      updatePromptGraph((state) => ({
        ...state,
        nodes: [...state.nodes, node],
      }))
    ) {
      setSelected(node.id);
      setDetails(false);
      if (!at) fit([node]);
      requestAnimationFrame(() => focusCard(node.id));
    }
  }
  function bindGalleryImage(id: string, asset: Asset) {
    const state = useStore.getState();
    if (state.project.id !== project.id) return false;
    const current = state.project.promptGraph;
    const gallery = current.nodes.find((node) => node.id === id);
    if (gallery?.kind !== "reference" || !gallery.gallery || gallery.disabled)
      return false;
    if (gallery.source.kind === "image" && gallery.source.assetId === asset.id)
      return true;
    const update = {
      kind: "prompt-graph" as const,
      graph: {
        ...current,
        nodes: current.nodes.map((node) =>
          node.id === id
            ? {
                ...gallery,
                source: { kind: "image" as const, assetId: asset.id },
              }
            : node,
        ),
      },
    };
    const archive = useAssetPreferences.getState().autoArchiveNodeImages;
    return state.project.assets.some((entry) => entry.id === asset.id)
      ? state.command(update)
      : state.batch([
          {
            kind: "add",
            assets: [archive ? asset : { ...asset, inLibrary: false }],
            nodes: [],
          },
          update,
        ]);
  }
  function openQuickImage(
    node: PromptGraphNode,
    asset: Asset,
    role?: GraphRole,
  ) {
    if (node.kind !== "reference" || node.source.kind !== "image") return;
    setPlacement(null);
    setQuickImage({ asset, role, source: node.source });
  }
  function addText(at?: Point) {
    const id = addGraphTextReference("", undefined, at);
    if (id) {
      setSelected(id);
      setDetails(true);
    }
  }
  function startGesture(
    event: ReactPointerEvent<HTMLElement>,
    node?: PromptGraphNode,
    resize = false,
  ) {
    // Gallery menus and previews portal outside the canvas. Their React
    // events still bubble here, but must never start canvas pointer capture.
    const target = event.target as HTMLElement;
    if (!event.currentTarget.contains(target) || event.button !== 0) return;
    const multi = event.ctrlKey || event.metaKey;
    const group =
      node && !resize && selectedIds.length > 1 && selectedIds.includes(node.id)
        ? selectedIds
        : undefined;
    if (node) {
      event.stopPropagation();
      if (!resize && (multi || (link && link !== node.id))) return;
      if (!group) setSelected(node.id);
      focusCard(node.id);
    } else if (
      target.closest(
        ".graph-card,.graph-ribbon,.graph-navigation,.graph-empty,.graph-link-status",
      )
    )
      return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const start = { x: event.clientX, y: event.clientY };
    gesture.current = {
      start,
      id: node?.id,
      x: node && resize ? dimensions(node).width : (node?.x ?? saved.x),
      y: node && resize ? dimensions(node).height : (node?.y ?? saved.y),
      resize,
      group,
      marquee: !node && multi,
    };
    if (!node) {
      canvas.current?.focus({ preventScroll: true });
      setLink(null);
      setSelected(null);
      setDetails(false);
      if (multi) setMarquee({ a: start, b: start });
    }
  }
  function resizeDimensions(state: Gesture, dx: number, dy: number) {
    const node = state.id ? getNode(state.id) : undefined;
    const size =
      node?.kind === "reference" && node.gallery
        ? graphGallerySize
        : graphCardSize;
    return {
      x: Math.min(
        graphCardSize.maxWidth,
        Math.max(size.minWidth, Math.round(state.x + dx / saved.zoom)),
      ),
      y: Math.min(
        graphCardSize.maxHeight,
        Math.max(size.minHeight, Math.round(state.y + dy / saved.zoom)),
      ),
    };
  }
  function move(event: ReactPointerEvent<HTMLElement>) {
    const state = gesture.current;
    if (!state) return;
    const scale = state.id ? saved.zoom : 1;
    const dx = event.clientX - state.start.x,
      dy = event.clientY - state.start.y;
    if (state.marquee) {
      setMarquee({ a: state.start, b: { x: event.clientX, y: event.clientY } });
      return;
    }
    setPreview({
      id: state.id,
      resize: state.resize,
      group: state.group,
      ...(state.group
        ? { x: dx / scale, y: dy / scale }
        : state.resize
          ? resizeDimensions(state, dx, dy)
          : {
              x: state.x + dx / scale,
              y: state.y + dy / scale,
            }),
    });
  }
  function finish(event: ReactPointerEvent<HTMLElement>) {
    const state = gesture.current;
    if (!state) return;
    gesture.current = null;
    const dx = event.clientX - state.start.x,
      dy = event.clientY - state.start.y;
    if (state.marquee) {
      if (Math.hypot(dx, dy) > 3)
        setSelection(
          nodesInMarquee(state.start, { x: event.clientX, y: event.clientY }),
        );
      setMarquee(null);
      return;
    }
    if (Math.hypot(dx, dy) > 3) {
      if (state.id && state.resize) {
        const size = resizeDimensions(state, dx, dy);
        changeNode(state.id, (node) => ({
          ...node,
          cardWidth: size.x,
          cardHeight: size.y,
        }));
      } else if (state.group)
        moveNodes(state.group, dx / saved.zoom, dy / saved.zoom);
      else if (state.id)
        changeNode(state.id, (node) => ({
          ...node,
          x: state.x + dx / saved.zoom,
          y: state.y + dy / saved.zoom,
        }));
      else setViewport({ ...saved, x: state.x + dx, y: state.y + dy });
    } else if (state.id && !state.resize) {
      setSelected(state.id);
      setDetails(true);
    }
    setPreview(null);
  }
  function worldAt(x: number, y: number, vp = viewport) {
    const rect = canvas.current!.getBoundingClientRect();
    return {
      x: (x - rect.left - vp.x) / vp.zoom,
      y: (y - rect.top - vp.y) / vp.zoom,
    };
  }
  function world(x: number, y: number) {
    return worldAt(x, y, viewport);
  }
  function nodesInMarquee(start: Point, end: Point) {
    const a = world(start.x, start.y);
    const b = world(end.x, end.y);
    const left = Math.min(a.x, b.x),
      right = Math.max(a.x, b.x);
    const top = Math.min(a.y, b.y),
      bottom = Math.max(a.y, b.y);
    return graph.nodes
      .filter((node) => {
        const { width, height } = graphCardDimensions(node);
        return (
          node.x < right &&
          node.x + width > left &&
          node.y < bottom &&
          node.y + height > top
        );
      })
      .map((node) => node.id);
  }
  function moveNodes(ids: string[], dx: number, dy: number) {
    return updatePromptGraph((state) => ({
      ...state,
      nodes: state.nodes.map((node) =>
        ids.includes(node.id)
          ? { ...node, x: node.x + dx, y: node.y + dy }
          : node,
      ),
    }));
  }
  function drop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    const at = world(event.clientX, event.clientY);
    const presetId = event.dataTransfer.getData(graphNodePresetMime);
    if (presetId) {
      const preset = useAi
        .getState()
        .config?.graphNodePresets.find(({ id }) => id === presetId);
      if (preset) {
        const id = addGraphNodePreset(preset, at);
        if (id) setSelected(id);
      }
      return;
    }
    const draggedIds = readDraggedAssetIds(event.dataTransfer);
    const draggedAssets = draggedIds
      .map((id) => project.assets.find((item) => item.id === id))
      .filter((item): item is Asset => !!item);
    const object = event.dataTransfer.getData("application/x-tk-object");
    const character = event.dataTransfer.getData("application/x-tk-character");
    if (draggedAssets.length) requestGraphImageReferences(draggedAssets, at);
    else if (object) void placeObject(object, at);
    else if (character) void placeCharacter(character, at);
    else void importDroppedImages(event.dataTransfer, at);
  }
  function connect(to: string, from = link) {
    if (from && connectGraphNodes(from, to)) {
      setLink(null);
      setLinkTarget("");
      focusCard(to);
      useStore.getState().notify("已将内容接入下游卡片");
    }
  }
  function openNext(node: PromptGraphNode, x: number, y: number, at?: Point) {
    setNextMenu({ id: node.id, x, y, at });
    setLink(null);
    setLinkTarget("");
  }
  function stopWirePan(commitViewport = true) {
    const drag = dragLink.current;
    if (!drag) return;
    if (drag.frame) {
      window.clearInterval(drag.frame);
      drag.frame = 0;
    }
    if (drag.panned) {
      if (commitViewport) setViewport(drag.viewport);
      setPreview(null);
      drag.panned = false;
    }
  }
  function stepWirePan() {
    const drag = dragLink.current;
    const view = canvas.current;
    if (!drag || !drag.moved || !view) {
      if (drag?.frame) {
        window.clearInterval(drag.frame);
        drag.frame = 0;
      }
      return;
    }
    const now = performance.now();
    const dt = drag.lastTime ? now - drag.lastTime : 16;
    drag.lastTime = now;
    const { x: dx, y: dy } = wireEdgePanDelta(
      drag.pointer,
      view.getBoundingClientRect(),
      dt,
    );
    if (!dx && !dy) {
      if (drag.frame) {
        window.clearInterval(drag.frame);
        drag.frame = 0;
      }
      return;
    }
    drag.viewport = {
      ...drag.viewport,
      x: drag.viewport.x + dx,
      y: drag.viewport.y + dy,
    };
    drag.panned = true;
    setPreview({ x: drag.viewport.x, y: drag.viewport.y });
    setWireTip({
      id: drag.id,
      side: drag.side,
      point: worldAt(drag.pointer.x, drag.pointer.y, drag.viewport),
    });
  }
  function wireHandlers(node: PromptGraphNode, side: "in" | "out") {
    return {
      onPointerDown(event: ReactPointerEvent<HTMLButtonElement>) {
        if (event.button !== 0) return;
        stopWirePan();
        const at = { x: event.clientX, y: event.clientY };
        dragLink.current = {
          id: node.id,
          side,
          start: at,
          pointer: at,
          moved: false,
          viewport: { ...viewport },
          panned: false,
          frame: 0,
          lastTime: 0,
        };
        event.currentTarget.setPointerCapture(event.pointerId);
      },
      onPointerMove(event: ReactPointerEvent<HTMLButtonElement>) {
        const drag = dragLink.current;
        if (!drag || !(event.buttons & 1)) return;
        drag.pointer = { x: event.clientX, y: event.clientY };
        if (
          !drag.moved &&
          Math.hypot(
            event.clientX - drag.start.x,
            event.clientY - drag.start.y,
          ) <= 5
        )
          return;
        drag.moved = true;
        setLink(null);
        setWireTip({
          id: node.id,
          side,
          point: worldAt(event.clientX, event.clientY, drag.viewport),
        });
        const view = canvas.current;
        if (view) {
          const { x: dx, y: dy } = wireEdgePanDelta(
            drag.pointer,
            view.getBoundingClientRect(),
            16,
          );
          if (dx || dy) {
            if (!drag.frame) {
              drag.lastTime = performance.now();
              drag.frame = window.setInterval(stepWirePan, 16);
            }
          } else if (drag.frame) {
            window.clearInterval(drag.frame);
            drag.frame = 0;
          }
        }
      },
      onPointerUp(event: ReactPointerEvent<HTMLButtonElement>) {
        const drag = dragLink.current;
        const finalViewport = drag?.viewport ?? viewport;
        const moved = Boolean(drag?.moved);
        stopWirePan(true);
        dragLink.current = null;
        setWireTip(null);
        if (!moved) return;
        const target = document.elementFromPoint(event.clientX, event.clientY);
        const other =
          target?.closest<HTMLElement>("[data-card-id]")?.dataset.cardId;
        if (other && other !== node.id) {
          if (side === "out") connect(other, node.id);
          else connect(node.id, other);
        } else if (
          !other &&
          side === "out" &&
          target?.closest(".graph-canvas") &&
          !target.closest(".graph-ribbon,.graph-navigation,.graph-link-status")
        ) {
          openNext(
            node,
            event.clientX,
            event.clientY,
            worldAt(event.clientX, event.clientY, finalViewport),
          );
        }
      },
      onPointerCancel() {
        stopWirePan(true);
        dragLink.current = null;
        setWireTip(null);
      },
      onLostPointerCapture() {
        if (!dragLink.current) return;
        stopWirePan(true);
        dragLink.current = null;
        setWireTip(null);
      },
    };
  }
  function duplicate(node: PromptGraphNode) {
    const at = graphInsertionPoint(project, graph.nodes, {
      x: node.x + 303,
      y: node.y,
    });
    const clone = {
      ...node,
      ...(node.kind === "reference" ? {} : { lastFailure: undefined }),
      ...(isGenerationNode(node) ? { jobId: undefined } : {}),
      ...at,
      id: crypto.randomUUID(),
      label: node.label.slice(0, 195) + " 副本",
    };
    if (
      updatePromptGraph((state) => ({
        nodes: [...state.nodes, clone],
        edges: [
          ...state.edges,
          ...state.edges
            .filter((edge) => edge.to === node.id)
            .map((edge) => ({ ...edge, to: clone.id })),
        ],
      }))
    ) {
      setSelected(clone.id);
      requestAnimationFrame(() => {
        const rect = canvas.current
          ?.querySelector('[data-card-id="' + CSS.escape(clone.id) + '"]')
          ?.getBoundingClientRect();
        const view = canvas.current?.getBoundingClientRect();
        if (
          rect &&
          view &&
          (rect.right > view.right || rect.bottom > view.bottom)
        )
          fit([node, clone]);
        focusCard(clone.id);
      });
    }
  }
  function rename(node: PromptGraphNode) {
    select(node);
    requestAnimationFrame(() => {
      const input = document.querySelector<HTMLInputElement>(
        '.graph-details [aria-label="卡片名称"]',
      );
      input?.focus();
      input?.select();
    });
  }
  function remove(ids: string[]) {
    if (!removeGraphCards(ids)) return;
    setSelected(null);
    setDetails(false);
    if (link && ids.includes(link)) setLink(null);
    canvas.current?.focus({ preventScroll: true });
  }
  function canRun(node: PromptGraphNode) {
    const inputs = enabledGraphInputs(graph, node.id);
    return (
      !node.disabled &&
      node.kind !== "reference" &&
      (usesLocalTagOutput(project,node)||!graphReplacementInputs(graph, node)?.problem) &&
      (inputs.length > 0 || !!node.manual) &&
      statuses[node.id]?.state !== "running"
    );
  }
  function handleKeys(event: ReactKeyboardEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement;
    if (
      event.isDefaultPrevented() ||
      !event.currentTarget.contains(target) ||
      target.closest("input,textarea,select,[contenteditable],.graph-gallery")
    )
      return;
    if (placement && ["Escape", "Enter"].includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
      const source = getNode(placement.sourceId);
      if (event.key === "Enter" && source && !source.disabled)
        add("transform", source, "free");
      setPlacement(null);
      return;
    }
    const node =
      graph.nodes.find(
        (item) =>
          item.id ===
          target.closest<HTMLElement>("[data-card-id]")?.dataset.cardId,
      ) ?? active;
    const mod = event.ctrlKey || event.metaKey;
    let action: (() => void) | undefined;
    if (mod && event.key === "0") action = () => fit(graph.nodes);
    if (
      !node &&
      (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10"))
    ) {
      action = () => {
        const rect = canvas.current?.getBoundingClientRect();
        if (rect)
          setCanvasMenu({
            x: rect.left + rect.width / 2,
            y: rect.top + rect.height / 2,
          });
      };
    }
    if (event.key === "Escape")
      action = () => {
        setMenu(null);
        if (link) {
          setLink(null);
          setLinkTarget("");
          return;
        }
        setLink(null);
        setDetails(false);
        setSelected(null);
        canvas.current?.focus({ preventScroll: true });
      };
    if (node) {
      const key = event.key.toLowerCase();
      if (mod && key === "m" && !event.shiftKey)
        action = () => toggleDisabled(node);
      if (
        !mod &&
        !event.altKey &&
        key === "l" &&
        !node.disabled &&
        !isGenerationNode(node)
      )
        action = () => {
          setLinkTarget("");
          setLink(link === node.id ? null : node.id);
        };
      if (
        key === "enter" &&
        !mod &&
        link &&
        node.id !== link &&
        !target.closest("button")
      )
        action = () => connect(node.id);
      if (mod && key === "d" && !event.shiftKey) action = () => duplicate(node);
      if (
        mod &&
        key === "c" &&
        !event.shiftKey &&
        !window.getSelection()?.toString()
      )
        action = () => void copy(node.id);
      if (event.key === "F2") action = () => rename(node);
      if (event.key === "Delete" && !mod && !event.shiftKey)
        action = () =>
          remove(selectedIds.includes(node.id) ? selectedIds : [node.id]);
      if (mod && key === "enter")
        action = () => {
          if (canRun(node)) runCard(node.id);
        };
      if (
        event.key === "ContextMenu" ||
        (event.shiftKey && event.key === "F10")
      )
        action = () => {
          const rect = canvas.current
            ?.querySelector('[data-card-id="' + CSS.escape(node.id) + '"]')
            ?.getBoundingClientRect();
          if (rect)
            setMenu({ id: node.id, x: rect.left + 16, y: rect.top + 34 });
        };
      const direction = {
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
        ArrowUp: [0, -1],
        ArrowDown: [0, 1],
      }[event.key];
      if (direction && !mod && !event.altKey && !target.closest("button")) {
        const step = event.shiftKey ? 16 : 2;
        action = () =>
          moveNodes(
            selectedIds.includes(node.id) ? selectedIds : [node.id],
            direction[0] * step,
            direction[1] * step,
          );
      }
    }
    if (
      selectedIds.length > 1 &&
      !target.closest("button") &&
      (!node || selectedIds.includes(node.id))
    ) {
      const delta = {
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
        ArrowUp: [0, -1],
        ArrowDown: [0, 1],
      }[event.key];
      if (!mod && !event.altKey && delta) {
        const step = event.shiftKey ? 16 : 2;
        action = () => moveNodes(selectedIds, delta[0] * step, delta[1] * step);
      }
      if (!mod && !event.shiftKey && event.key === "Delete")
        action = () => remove(selectedIds);
      if (mod && event.key.toLowerCase() === "m" && !event.shiftKey) {
        const disabled = graph.nodes.some(
          (node) => selectedIds.includes(node.id) && !node.disabled,
        );
        action = () => {
          updatePromptGraph((state) => ({
            ...state,
            nodes: state.nodes.map((node) =>
              selectedIds.includes(node.id)
                ? { ...node, disabled: disabled || undefined }
                : node,
            ),
          }));
          setLink(null);
        };
      }
    }
    if (action) {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat || event.key.startsWith("Arrow")) action();
    }
  }
  const getNode = (id: string) => graph.nodes.find((node) => node.id === id);
  const menuNode = menu && getNode(menu.id);
  const menuSource =
    menuNode &&
    !menuNode.disabled &&
    menuNode.kind === "reference" &&
    menuNode.source.kind === "image"
      ? menuNode.source
      : undefined;
  const menuAsset =
    menuSource && project.assets.find((item) => item.id === menuSource.assetId);
  const nextSource = nextMenu && getNode(nextMenu.id);
  const canReceive = (node: PromptGraphNode, from = link) =>
    !!from &&
    node.id !== from &&
    node.kind !== "reference" &&
    !graphConnectionProblem(graph, from, node.id);
  const upstream = new Set<string>();
  if (selected) {
    const pending = [selected];
    for (let i = 0; i < pending.length; i++) {
      for (const id of graphInputs(graph, pending[i])) {
        if (upstream.has(id)) continue;
        upstream.add(id);
        pending.push(id);
      }
    }
  }
  function pathBetween(from: Point, to: Point) {
    const span = Math.max(40, Math.abs(to.x - from.x) / 2);
    return (
      "M " +
      from.x +
      " " +
      from.y +
      " C " +
      (from.x + span) +
      " " +
      from.y +
      ", " +
      (to.x - span) +
      " " +
      to.y +
      ", " +
      to.x +
      " " +
      to.y
    );
  }
  const outlet = (node: PromptGraphNode) => ({
    x: position(node).x + dimensions(node).width,
    y: position(node).y + 24,
  });
  const inlet = (node: PromptGraphNode) => ({
    x: position(node).x - 11,
    y: position(node).y + 24,
  });
  const wireNode = wireTip && getNode(wireTip.id);
  const wireReceiver = wireMenu && getNode(wireMenu.to);
  const boxOffset =
    marquee || imageEntry ? canvas.current?.getBoundingClientRect() : undefined;
  const inBox = marquee ? nodesInMarquee(marquee.a, marquee.b) : selectedIds;
  const failureNode = graph.nodes.find(({ id }) => id === failureNodeId);
  const modelFailure = failureNode?.kind === "reference" ? undefined : failureNode?.lastFailure;
  return (
    <section className="graph-shell">
      {workflowMode === "puzzle" ? (
        <GraphPuzzleStage key={project.id}
          selected={selected}
          historyView={historyView}
          inspector={inspector}
          closeHistory={()=>showHistory(undefined)}
          inspectorId={details?active?.id:undefined}
          onSelectNode={setSelected}
          onOpenDetails={(id,toggle) => {
            if (!commitDraft()) return;
            setSelected(id);
            showHistory(undefined);
            setDetails(!(toggle && details && selected === id));
          }}
          onRunCard={runCard}
          onPreviewAsset={setImagePreview}
          onViewFailure={setFailureNodeId}
        />
      ) : (
      <div
        ref={canvas}
        className="graph-canvas"
        data-placing={!!placement}
        aria-label="无限工作流画布"
        data-testid="graph-canvas"
        tabIndex={0}
        onKeyDown={handleKeys}
        onMouseDownCapture={preventGraphMiddleClick}
        onAuxClickCapture={preventGraphMiddleClick}
        onPointerDownCapture={(event) => {
          if (event.button === 1) {
            if (!isGraphPanSurface(event)) return;
            event.preventDefault();
            event.stopPropagation();
            if (gesture.current) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            gesture.current = {
              start: { x: event.clientX, y: event.clientY },
              x: saved.x,
              y: saved.y,
            };
            return;
          }
          const target = event.target as HTMLElement;
          if (
            !placement ||
            event.button !== 0 ||
            !event.currentTarget.contains(target) ||
            target.closest(
              ".graph-ribbon,.graph-navigation,.graph-link-status,.graph-context-menu,.graph-gallery",
            )
          )
            return;
          event.preventDefault();
          event.stopPropagation();
          const source = getNode(placement.sourceId);
          if (source && !source.disabled)
            add(
              "transform",
              source,
              "free",
              world(event.clientX, event.clientY),
            );
          setPlacement(null);
        }}
        onPointerDown={(e) => startGesture(e)}
        onContextMenu={(event) => {
          const target = event.target as Element;
          if (
            !event.currentTarget.contains(target) ||
            target.closest(
              ".graph-card,.graph-ribbon,.graph-navigation,.graph-link-status,.graph-gallery",
            )
          )
            return;
          event.preventDefault();
          setPlacement(null);
          setWireTip(null);
          setCanvasMenu({ x: event.clientX, y: event.clientY });
        }}
        onPointerMove={(event) => {
          if (placement && !event.buttons)
            setPlacement({
              ...placement,
              at: world(event.clientX, event.clientY),
            });
          move(event);
        }}
        onPointerUp={finish}
        onPointerCancel={() => {
          gesture.current = null;
          setPreview(null);
          setMarquee(null);
          setWireTip(null);
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={drop}
      >
        <div className="graph-ribbon">
          <button
            className="graph-button graph-primary"
            aria-label="添加参考图"
            onClick={() => void importImages()}
          >
            <ImagePlus size={16} /> 添加参考
          </button>
          <button
            className="graph-button"
            aria-label="打开画廊节点"
            onClick={() => openGallery()}
            title="一个节点浏览全部图源，点图即切换参考"
          >
            <Images size={16} /> 画廊节点
          </button>
          <button className="graph-button" onClick={() => addText()}>
            <Plus size={15} />
            文字
          </button>
          <button
            className="graph-button"
            title={roleHelp.free}
            onClick={() => add("transform")}
          >
            添加处理
          </button>
          <button className="graph-button" onClick={() => add("combine")}>
            组合
          </button>
          <button className="graph-button" onClick={() => add("output")}>
            输出
          </button>
          <button className="graph-button" onClick={() => add("generation")}>
            生图
          </button>
          <button
            className="graph-button graph-wire-toggle"
            aria-label="显示连线"
            aria-pressed={wires}
            onClick={() => setWires(!wires)}
          >
            <GitBranch size={15} /> {wires ? "隐藏线路" : "显示线路"}
          </button>
          <button
            className="graph-button"
            aria-label="整理卡片"
            disabled={graph.nodes.length < 2}
            onClick={arrange}
          >
            <LayoutGrid size={15} /> 整理
          </button>
        </div>
        {marquee && boxOffset && (
          <div
            className="graph-marquee"
            aria-hidden="true"
            style={{
              left: Math.min(marquee.a.x, marquee.b.x) - boxOffset.left,
              top: Math.min(marquee.a.y, marquee.b.y) - boxOffset.top,
              width: Math.abs(marquee.a.x - marquee.b.x),
              height: Math.abs(marquee.a.y - marquee.b.y),
            }}
          />
        )}
        {!graph.nodes.length && (
          <div className="graph-empty">
            <Images size={31} />
            <strong>把参考图放到画布上</strong>
            <p>
              选图后可直接换人物，也可提取服装、背景或构图，再组合成提示词。
            </p>
            <button
              className="graph-button graph-primary"
              onClick={() => void importImages()}
            >
              选择参考图
            </button>
            {!!project.assets.length && !project.workspace.left && (
              <button
                className="graph-button"
                onClick={() => useStore.getState().workspace({ left: 296 })}
              >
                从项目素材选
              </button>
            )}
          </div>
        )}
        {link && (
          <div className="graph-link-status">
            <Link2 size={14} />
            <span>从「{getNode(link)?.label}」传出，点击接收卡片</span>
            <select
              aria-label="选择接收卡片"
              value={linkTarget}
              onChange={(event) => setLinkTarget(event.currentTarget.value)}
            >
              <option value="">或从列表选择…</option>
              {graph.nodes
                .filter((node) => canReceive(node))
                .map((node) => (
                  <option key={node.id} value={node.id}>
                    {node.label}
                  </option>
                ))}
            </select>
            <button disabled={!linkTarget} onClick={() => connect(linkTarget)}>
              接入
            </button>
            <button aria-label="取消连线" onClick={() => setLink(null)}>
              <X size={15} />
            </button>
          </div>
        )}
        <div
          className="graph-world"
          style={{
            transform:
              "translate(" +
              viewport.x +
              "px," +
              viewport.y +
              "px) scale(" +
              viewport.zoom +
              ")",
          }}
        >
          {placement?.at && (
            <div
              aria-hidden="true"
              className="graph-placement-preview"
              style={{
                left: placement.at.x,
                top: placement.at.y,
                width: graphCardSize.width,
                height: graphCardSize.height,
              }}
            />
          )}
          <svg className="graph-edges" width="1" height="1" aria-hidden="true">
            <defs>
              <marker
                id="graph-flow-arrow"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="5"
                markerHeight="5"
                orient="auto"
              >
                <polygon points="0,0 10,5 0,10" fill="context-stroke" />
              </marker>
            </defs>
            {(wires || link) &&
              graph.edges.map((edge) => {
                const { from, to } = edge;
                const a = getNode(from),
                  b = getNode(to);
                if (!a || !b) return null;
                const d = pathBetween(outlet(a), inlet(b));
                return (
                  <g key={from + ">" + to}>
                    <path
                      data-disabled={!!(a.disabled || b.disabled || edgeMuted(graph, edge))}
                      data-highlight={
                        (upstream.has(from) &&
                          (selected === to || upstream.has(to))) ||
                        selected === from
                      }
                      d={d}
                      vectorEffect="non-scaling-stroke"
                      markerEnd="url(#graph-flow-arrow)"
                    />
                    <path
                      className="graph-wire-hit"
                      data-from={from}
                      data-to={to}
                      d={d}
                      vectorEffect="non-scaling-stroke"
                      onContextMenu={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        setWireMenu({
                          from,
                          to,
                          x: event.clientX,
                          y: event.clientY,
                        });
                      }}
                    >
                      <title>
                        {a.label} → {b.label}
                      </title>
                    </path>
                  </g>
                );
              })}
            {wireTip && wireNode && (
              <path
                data-highlight="true"
                d={
                  wireTip.side === "out"
                    ? pathBetween(outlet(wireNode), wireTip.point)
                    : pathBetween(wireTip.point, inlet(wireNode))
                }
                vectorEffect="non-scaling-stroke"
              />
            )}
          </svg>
          {graph.nodes.map((node) => {
            const receives = canReceive(node);
            const dragCandidate =
              wireTip &&
              (wireTip.side === "out"
                ? canReceive(node, wireTip.id)
                : node.id !== wireTip.id &&
                  !graphConnectionProblem(graph, node.id, wireTip.id));
            const inputs = graphInputs(graph, node.id);
            const activeInputs = enabledGraphInputs(graph, node.id);
            const replacement = graphReplacementInputs(graph, node);
            const status = graphNodeStatus(project, node.id);
            const run = statuses[node.id];
            const failure = node.kind === "reference" ? undefined : node.lastFailure;
            const runMessage = run?.error ?? failure?.message;
            const isRunning = run?.state === "running";
            const text =
              graphNodeText(project, node.id) ||
              (node.kind !== "reference" ? node.result?.text : "");
            const asset =
              node.kind === "reference" && node.source.kind === "image"
                ? project.assets.find(
                    (item) =>
                      node.source.kind === "image" &&
                      item.id === node.source.assetId,
                  )
                : undefined;
            return (
              <article
                key={node.id}
                className="graph-card"
                data-kind={node.kind}
                data-disabled={!!node.disabled}
                data-selected={inBox.includes(node.id)}
                data-upstream={upstream.has(node.id)}
                data-link-target={receives || !!dragCandidate}
                data-card-id={node.id}
                aria-label={node.label}
                tabIndex={0}
                style={{
                  left: position(node).x,
                  top: position(node).y,
                  ...dimensions(node),
                }}
                onClickCapture={(event) => {
                  if (
                    !receives ||
                    event.ctrlKey ||
                    event.metaKey ||
                    !event.currentTarget.contains(event.target as Node) ||
                    (event.target as HTMLElement).closest(
                      ".graph-port-out,.graph-node-disable,.graph-card-resize,.graph-gallery",
                    )
                  )
                    return;
                  event.stopPropagation();
                  connect(node.id);
                }}
                onClick={(event) => {
                  if (!event.currentTarget.contains(event.target as Node))
                    return;
                  if (
                    (event.ctrlKey || event.metaKey) &&
                    !(event.target as HTMLElement).closest("button,select")
                  ) {
                    setSelection((current) =>
                      current.includes(node.id)
                        ? current.filter((id) => id !== node.id)
                        : [...current, node.id],
                    );
                    setDetails(false);
                    focusCard(node.id);
                    return;
                  }
                  if (
                    selectedIds.length > 1 &&
                    selectedIds.includes(node.id) &&
                    (event.target as HTMLElement).closest(".graph-card-head")
                  )
                    return;
                  select(node);
                  focusCard(node.id);
                }}
                onContextMenu={(event) => {
                  if (
                    !event.currentTarget.contains(event.target as Node) ||
                    (event.target as HTMLElement).closest(
                      ".graph-gallery input",
                    )
                  )
                    return;
                  event.preventDefault();
                  event.stopPropagation();
                  if (!selectedIds.includes(node.id)) setSelected(node.id);
                  focusCard(node.id);
                  setMenu({ id: node.id, x: event.clientX, y: event.clientY });
                }}
              >
                <div
                  className="graph-card-head"
                  onPointerDown={(e) => startGesture(e, node)}
                >
                  <span>
                    {node.kind === "transform"
                      ? roleLabels[node.role]
                      : isGenerationNode(node)
                        ? "生图"
                        : node.kind === "reference" && node.gallery
                          ? "画廊"
                          : labels[node.kind]}
                  </span>
                  <strong title={node.label}>{node.label}</strong>
                  <button
                    className="graph-node-disable"
                    aria-label={
                      node.disabled
                        ? "恢复节点 " + node.label
                        : "停用节点 " + node.label
                    }
                    title={
                      node.disabled
                        ? "恢复节点 · Ctrl+M"
                        : "停用并折叠 · Ctrl+M"
                    }
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={(event) => {
                      event.stopPropagation();
                      toggleDisabled(node);
                      focusCard(node.id);
                    }}
                  >
                    {node.disabled ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
                {node.kind !== "reference" && (
                  <button
                    className="graph-port graph-port-in"
                    data-input-id={node.id}
                    aria-label={"接入 " + node.label}
                    aria-haspopup={inputs.length ? "menu" : undefined}
                    aria-expanded={
                      inputs.length
                        ? wireMenu?.to === node.id && !wireMenu.from
                        : undefined
                    }
                    title={
                      inputs.length
                        ? "点击按来源断开单条连线。也可反向拖线添加输入。\n" +
                          inputs
                            .map(
                              (id, index) =>
                                `${inputPurpose(graph, node, id, index, getNode(id))} · ${getNode(id)?.label ?? id}`,
                            )
                            .join("\n")
                        : "可接收多张卡片。点击打开来源列表。"
                    }
                    {...wireHandlers(node, "in")}
                    onContextMenu={(event) => {
                      if (!inputs.length) return;
                      event.preventDefault();
                      event.stopPropagation();
                      setWireMenu({
                        to: node.id,
                        x: event.clientX,
                        y: event.clientY,
                      });
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!dragLink.current?.moved) {
                        if (link) connect(node.id);
                        else if (inputs.length) {
                          const rect = e.currentTarget.getBoundingClientRect();
                          setWireMenu({
                            to: node.id,
                            x: rect.left,
                            y: rect.bottom + 3,
                          });
                        } else select(node);
                      }
                      dragLink.current = null;
                    }}
                  >
                    <span>
                      {inputs.length ? `${inputs.length} 路输入` : "接入"}
                    </span>
                  </button>
                )}
                {!isGenerationNode(node) && (
                  <button
                    className="graph-port graph-port-out"
                    data-link={link === node.id}
                    aria-label={"传出 " + node.label}
                    title="点击后选择接收卡片（L），也可拖到卡片或空白处"
                    {...wireHandlers(node, "out")}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!dragLink.current?.moved) {
                        setLinkTarget("");
                        setLink(link === node.id ? null : node.id);
                      }
                      dragLink.current = null;
                    }}
                  >
                    <span>传出</span>
                  </button>
                )}
                {!node.disabled && (
                  <>
                    <div
                      className="graph-card-content"
                      onClick={(event) => {
                        if (node.kind === "reference" && node.gallery)
                          event.stopPropagation();
                      }}
                    >
                      {node.kind === "reference" && node.gallery ? (
                        <ToolkitGallery
                          key={project.id + node.id}
                          binding={{
                            nodeId: node.id,
                            asset,
                            select: (picked) =>
                              bindGalleryImage(node.id, picked),
                          }}
                        />
                      ) : (
                        <>
                          {referenceImage(node, asset, setImagePreview)}
                          <p className="graph-card-text">
                            {text ||
                              (node.kind === "reference" &&
                              node.source.kind === "image"
                                ? asset
                                  ? asset.name
                                  : "素材不可用"
                                : node.kind === "reference"
                                  ? "添加引用内容"
                                  : failure
                                    ? "已保留模型原文"
                                  : activeInputs.length
                                    ? "等待运行"
                                    : inputs.length
                                      ? "所有上游均已停用"
                                      : isGenerationNode(node) &&
                                          node.workflowId &&
                                          historicalTemplates.has(
                                            node.workflowId,
                                          )
                                        ? "可直接按原历史复跑"
                                        : "连接来源后运行")}
                          </p>
                        </>
                      )}
                    </div>
                    {!!(run || failure) && (
                      <div
                        className={
                          isRunning ? "graph-card-state" : "graph-card-state graph-error"
                        }
                        title={isRunning ? undefined : runMessage}
                        role={isRunning ? "status" : "alert"}
                      >
                        {isRunning ? (
                          <LoaderCircle className="graph-spin" size={13} />
                        ) : (
                          <CircleAlert size={13} />
                        )}
                        <span>{isRunning ? "正在反推…" : runMessage}</span>
                        {failure && !isRunning && (
                          <button
                            type="button"
                            className="graph-button graph-raw-output-button"
                            onClick={(event) => {
                              event.stopPropagation();
                              setFailureNodeId(node.id);
                            }}
                          >
                            查看模型原文
                          </button>
                        )}
                      </div>
                    )}
                    {status === "stale" && !run && !failure && (
                      <div className="graph-card-state">
                        设置或上游已修改 · 等待更新
                      </div>
                    )}
                    <div
                      className="graph-card-footer"
                      onClick={(event) => event.stopPropagation()}
                    >
                      {node.kind === "reference" && node.gallery ? (
                        <>
                          <button
                            disabled={!asset}
                            onClick={() => asset && openQuickImage(node, asset)}
                          >
                            快速反推
                          </button>
                          <button
                            disabled={!asset}
                            onClick={() =>
                              asset &&
                              openQuickImage(node, asset, "replacement")
                            }
                          >
                            换人物
                          </button>
                        </>
                      ) : node.kind === "reference" ? (
                        <>
                          {asset && !isLibraryAsset(asset) && (
                            <button
                              title="将此节点图片存入左侧项目素材"
                              onClick={() => saveAssetsToLibrary([asset.id])}
                            >
                              <Archive size={13} /> 存入素材
                            </button>
                          )}
                          <button
                            title="点击后在画布上指定处理卡位置，自动接线。按 Enter 放在参考旁。"
                            onClick={() => placeProcessing(node)}
                          >
                            处理这份参考
                          </button>
                        </>
                      ) : isGenerationNode(node) ? (
                        <>
                          <button onClick={() => select(node)}>
                            {node.workflowId ? "预览与提交" : "选择生图模板"}
                          </button>
                          <span>
                            {node.workflowId &&
                            historicalTemplates.has(node.workflowId)
                              ? "原工作流参数"
                              : `${node.width} × ${node.height}`}
                          </span>
                        </>
                      ) : (
                        <>
                          {node.kind === "transform" && (
                            <select
                              aria-label="处理方式"
                              title={[
                                roleLabels[node.role] +
                                  " · " +
                                  roleHelp[node.role],
                                ...graphRoles
                                  .filter((role) => role !== node.role)
                                  .map(
                                    (role) =>
                                      roleLabels[role] + " · " + roleHelp[role],
                                  ),
                              ].join("\n")}
                              value={node.role}
                              onChange={(event) =>
                                setRole(
                                  node,
                                  event.currentTarget.value as GraphRole,
                                )
                              }
                            >
                              {(
                                [
                                  "free",
                                  ...graphRoles.filter(
                                    (role) => role !== "free",
                                  ),
                                ] as GraphRole[]
                              ).map((role) => (
                                <option
                                  key={role}
                                  value={role}
                                  title={roleHelp[role]}
                                >
                                  {roleLabels[role]}
                                </option>
                              ))}
                            </select>
                          )}
                          <button
                            disabled={
                              run?.state === "running" ||
                              (!replacement &&
                                !activeInputs.length &&
                                !node.manual)
                            }
                            onClick={() =>
                              replacement?.problem&&!usesLocalTagOutput(project,node)
                                ? select(node)
                                : runCard(node.id, true)
                            }
                          >
                            {node.kind === "output"
                              ? "生成成品词"
                              : node.kind === "combine"
                                ? "组合提示词"
                                : replacement?.problem
                                  ? replacement.anchor
                                    ? "选择新人物"
                                    : "接入原图"
                                  : "生成本步词"}
                          </button>
                          {node.kind === "output" ? (
                            <>
                              <button
                                disabled={status !== "ready"}
                                onClick={() => void copy(node.id)}
                              >
                                复制
                              </button>
                              <span>
                                {node.width} × {node.height}
                              </span>
                            </>
                          ) : (
                            <button
                              onClick={() => select(node)}
                              title="打开侧栏，选择模型、Skill 和参考内容"
                            >
                              编辑
                            </button>
                          )}
                        </>
                      )}
                      {!isGenerationNode(node) && (
                        <button
                          aria-label={"添加下一步 " + node.label}
                          title="新建并自动接线"
                          onClick={(event) => {
                            const rect =
                              event.currentTarget.getBoundingClientRect();
                            openNext(node, rect.left, rect.bottom + 4);
                          }}
                        >
                          <Plus size={13} /> 下一步
                        </button>
                      )}
                    </div>
                    <span
                      className="graph-card-resize"
                      title="拖动调整节点大小"
                      data-testid="graph-card-resize"
                      onPointerDown={(event) => {
                        if (event.button === 0) startGesture(event, node, true);
                      }}
                      onClick={(event) => event.stopPropagation()}
                    />
                  </>
                )}
              </article>
            );
          })}
        </div>
        {placement && (
          <div
            className="graph-link-status"
            data-testid="graph-placement"
            role="status"
          >
            点击画布放置处理卡 · Enter 自动放置
            <button className="graph-button" onClick={() => setPlacement(null)}>
              取消 · Esc
            </button>
          </div>
        )}
        <div className="graph-navigation">
          {selectedIds.length > 1 && (
            <span role="status">{selectedIds.length} 个节点</span>
          )}
          <button aria-label="缩小工作流" onClick={() => zoomAt(1 / 1.2)}>
            <Minus size={16} />
          </button>
          <button title="恢复 100%" onClick={() => zoomAt(1 / saved.zoom)}>
            {Math.round(saved.zoom * 100)}%
          </button>
          <button aria-label="放大工作流" onClick={() => zoomAt(1.2)}>
            <Plus size={16} />
          </button>
          <button aria-label="查看全部" onClick={() => fit(graph.nodes)}>
            <Maximize size={15} />
          </button>
          <button
            aria-label="聚焦选中"
            disabled={!selectedIds.length}
            onClick={() =>
              fit(graph.nodes.filter((node) => selectedIds.includes(node.id)))
            }
          >
            <Focus size={16} />
          </button>
        </div>
        {canvasMenu && (
          <GraphCardMenu
            title="工作流画布"
            x={canvasMenu.x}
            y={canvasMenu.y}
            onClose={() => setCanvasMenu(null)}
            actions={[
              {
                label: "从剪贴板粘贴到这里",
                keyHint: "Ctrl+V",
                run: () => void paste(false, world(canvasMenu.x, canvasMenu.y)),
              },
              {
                label: "添加参考图",
                run: () =>
                  void importImages(
                    undefined,
                    world(canvasMenu.x, canvasMenu.y),
                  ),
              },
              {
                label: "添加文字",
                run: () => addText(world(canvasMenu.x, canvasMenu.y)),
              },
              {
                label: "打开画廊节点",
                run: () => openGallery(world(canvasMenu.x, canvasMenu.y)),
              },
              ...(
                [
                  ["添加处理", "transform"],
                  ["组合提示词", "combine"],
                  ["输出提示词", "output"],
                  ["生图", "generation"],
                ] as const
              ).map(([label, kind]) => ({
                label,
                run: () =>
                  add(
                    kind,
                    undefined,
                    undefined,
                    world(canvasMenu.x, canvasMenu.y),
                  ),
              })),
              {
                label: "查看全部节点",
                keyHint: "Ctrl+0",
                disabled: !graph.nodes.length,
                run: () => fit(graph.nodes),
              },
              {
                label: "聚焦选中节点",
                disabled: !selectedIds.length,
                run: () =>
                  fit(graph.nodes.filter(({ id }) => selectedIds.includes(id))),
              },
              { label: "恢复 100% 缩放", run: () => zoomAt(1 / saved.zoom) },
              {
                label: "整理卡片",
                disabled: graph.nodes.length < 2,
                run: arrange,
              },
              {
                label: wires ? "隐藏连线" : "显示连线",
                run: () => setWires(!wires),
              },
            ]}
          />
        )}
        {menu && menuNode && (
          <GraphCardMenu
            title={menuNode.label}
            x={menu.x}
            y={menu.y}
            onClose={() => setMenu(null)}
            actions={[
              { label: "编辑卡片", run: () => select(menuNode) },
              ...(menuAsset
                ? [
                    {
                      label: "放大查看",
                      run: () => setImagePreview(menuAsset),
                    },
                    ...(isLibraryAsset(menuAsset)
                      ? [
                          {
                            label: "在素材中定位",
                            run: () => locateAssetInLibrary(menuAsset.id),
                          },
                        ]
                      : [
                          {
                            label: "存入项目素材",
                            run: () => saveAssetsToLibrary([menuAsset.id]),
                          },
                        ]),
                    ...(menuSource && isPartialCrop(menuSource.crop)
                      ? [
                          {
                            label: "将裁切存为新素材",
                            run: () =>
                              void saveNodeImageToLibrary(menuAsset.id, {
                                crop: menuSource.crop,
                                name: menuNode.label,
                              }),
                          },
                        ]
                      : []),
                    {
                      label: "快速反推",
                      run: () => openQuickImage(menuNode, menuAsset),
                    },
                    {
                      label: "换人物",
                      run: () =>
                        openQuickImage(menuNode, menuAsset, "replacement"),
                    },
                  ]
                : []),
              ...(() => {
                if (selectedIds.length <= 1) return [];
                const batchAssetIds = [
                  ...new Set(
                    graph.nodes
                      .filter(
                        (item) =>
                          selectedIds.includes(item.id) &&
                          item.kind === "reference" &&
                          item.source.kind === "image",
                      )
                      .map((item) =>
                        item.kind === "reference" &&
                        item.source.kind === "image"
                          ? item.source.assetId
                          : "",
                      )
                      .filter((id) => {
                        const entry = project.assets.find((a) => a.id === id);
                        return !!entry && !isLibraryAsset(entry);
                      }),
                  ),
                ];
                return batchAssetIds.length
                  ? [
                      {
                        label: `将选中的 ${batchAssetIds.length} 张节点图存入素材`,
                        run: () => saveAssetsToLibrary(batchAssetIds),
                      },
                    ]
                  : [];
              })(),
              ...(!menuNode.disabled && !isGenerationNode(menuNode)
                ? [
                    {
                      label: "添加下一步并接线",
                      run: () => openNext(menuNode, menu.x, menu.y),
                    },
                    {
                      label: "接到已有卡片",
                      keyHint: "L",
                      run: () => {
                        setLinkTarget("");
                        setLink(menuNode.id);
                      },
                    },
                  ]
                : []),
              ...(!menuNode.disabled && menuNode.kind === "reference"
                ? [
                    {
                      label: "处理这份参考",
                      run: () => placeProcessing(menuNode),
                    },
                  ]
                : []),
              ...(menuNode.kind !== "reference"
                ? [
                    {
                      label: "运行到此卡",
                      keyHint: "Ctrl+Enter",
                      disabled: !canRun(menuNode),
                      run: () => runCard(menuNode.id),
                    },
                  ]
                : []),
              {
                label: menuNode.disabled ? "恢复节点" : "停用并折叠节点",
                keyHint: "Ctrl+M",
                run: () => toggleDisabled(menuNode),
              },
              {
                label: "还原节点尺寸",
                disabled: !menuNode.cardWidth && !menuNode.cardHeight,
                run: () =>
                  changeNode(menuNode.id, (item) => ({
                    ...item,
                    cardWidth: undefined,
                    cardHeight: undefined,
                  })),
              },
              {
                label: "复制提示词",
                keyHint: "Ctrl+C",
                disabled: !graphNodeText(project, menuNode.id),
                run: () => void copy(menuNode.id),
              },
              {
                label: "复制卡片",
                keyHint: "Ctrl+D",
                run: () => duplicate(menuNode),
              },
              { label: "重命名", keyHint: "F2", run: () => rename(menuNode) },
              { label: "聚焦卡片", run: () => fit([menuNode]) },
              {
                label:
                  selectedIds.length > 1
                    ? `移除选中 ${selectedIds.length} 个节点`
                    : "移除卡片",
                keyHint: "Del",
                run: () =>
                  remove(
                    selectedIds.includes(menuNode.id)
                      ? selectedIds
                      : [menuNode.id],
                  ),
              },
            ]}
          />
        )}
        {nextMenu && nextSource && (
          <GraphCardMenu
            title="添加并自动接线"
            x={nextMenu.x}
            y={nextMenu.y}
            onClose={() => setNextMenu(null)}
            actions={(
              [
                ["添加处理", "transform"],
                ["组合提示词", "combine"],
                ["输出提示词", "output"],
                ["生图", "generation"],
              ] as const
            )
              .filter(([, kind]) =>
                nextSource.kind === "output"
                  ? kind === "generation"
                  : !isGraphImage(nextSource) || kind !== "output",
              )
              .map(([label, kind]) => ({
                label,
                run: () => add(kind, nextSource, undefined, nextMenu.at),
              }))}
          />
        )}
        {wireMenu && wireReceiver && (
          <GraphCardMenu
            title={
              wireMenu.from
                ? `${getNode(wireMenu.from)?.label} → ${wireReceiver.label}`
                : `接入连线 · ${wireReceiver.label}`
            }
            x={wireMenu.x}
            y={wireMenu.y}
            onClose={() => setWireMenu(null)}
            actions={
              wireMenu.from
                ? [
                    {
                      label: "断开这条连线",
                      run: () => {
                        if (wireMenu.from)
                          disconnectGraphNodes(wireMenu.from, wireReceiver.id);
                      },
                    },
                  ]
                : [
                    ...graphInputs(graph, wireReceiver.id).map((id, index) => ({
                      label: `断开 ${inputPurpose(graph, wireReceiver, id, index, getNode(id))} · ${getNode(id)?.label ?? id}`,
                      run: () => disconnectGraphNodes(id, wireReceiver.id),
                    })),
                    { label: "查看输入详情", run: () => select(wireReceiver) },
                  ]
            }
          />
        )}
        {imageEntry && boxOffset && (
          <GraphCardMenu
            title={
              imageEntry.assets.length > 1
                ? `选择 ${imageEntry.assets.length} 张图片的用途`
                : "选择图片用途"
            }
            x={
              boxOffset.left +
              (imageEntry.at
                ? imageEntry.at.x * saved.zoom + saved.x
                : Math.min(130, boxOffset.width / 3))
            }
            y={
              boxOffset.top +
              (imageEntry.at ? imageEntry.at.y * saved.zoom + saved.y : 120)
            }
            onClose={() => setImageEntries((entries) => entries.slice(1))}
            actions={[
              {
                label: "仅添加图片",
                keyHint: "Enter",
                run: () => {
                  addGraphImageReferences(
                    imageEntry.assets,
                    imageEntry.at,
                    undefined,
                    imageEntry.forceLibrary,
                  );
                },
              },
              ...(
                [
                  ["只取构图", "composition"],
                  ["换人物", "replacement"],
                  ["参考表情", "expression"],
                  ["参考服装", "clothes"],
                  ["参考人物外观", "character"],
                  ["参考背景", "background"],
                  ["参考光线", "light"],
                  ["完整提取", "free"],
                ] as const
              ).map(([label, role]) => ({
                label,
                title: roleHelp[role],
                run: () => {
                  if (
                    !addGraphImageReferences(
                      imageEntry.assets,
                      imageEntry.at,
                      role,
                      imageEntry.forceLibrary,
                    )
                  )
                    return;
                  if (imageEntry.assets.length === 1) {
                    const latest = useStore
                      .getState()
                      .project.promptGraph.nodes.at(-1);
                    if (latest) setSelected(latest.id);
                  }
                },
              })),
            ]}
          />
        )}
      </div>
      )}
      <div ref={inspector} className="inspector-slide">
      {!historyView && active && !active.disabled && details && (
        <GraphDetails
          studio={workflowMode==="puzzle" && active.id===puzzleGroupId}
          key={active.id}
          node={active}
          templates={templates}
          setTemplates={setTemplates}
          close={() => {
            if (commitDraft()) setDetails(false);
          }}
          runCard={runCard}
          instructionInput={instructionInput}
          commitDraft={commitDraft}
          onGenerate={openGeneration}
          onPreview={setImagePreview}
          onViewFailure={() => setFailureNodeId(active.id)}
          onLocate={(node) => {
            select(node);
            fit([node]);
          }}
        />
      )}
      </div>
      {quickImage && (
        <QuickImagePrompt
          request={quickImage}
          onClose={() => setQuickImage(null)}
        />
      )}
      {imagePreview && (
        <ImagePreview
          name={imagePreview.name}
          src={`tkasset://image/${imagePreview.id}?full=1`}
          onClose={() => setImagePreview(null)}
        />
      )}
      {modelFailure && createPortal(
        <Dialog title="模型原文" onClose={() => setFailureNodeId(null)}>
          <GraphModelOutput key={failureNodeId} failure={modelFailure} adopt={(text) => {
            if (!failureNodeId || !text || statuses[failureNodeId]?.state === "running") return false;
            const current = useStore.getState().project;
            const task = graphTask(current, failureNodeId);
            if (!task || current.id !== project.id) return false;
            const saved = updatePromptGraph((g) => ({
              ...g,
              nodes: g.nodes.map((n) => n.kind !== "reference" && n.id === failureNodeId
                ? {...n, result: {text, signature: task.signature}, lastFailure: undefined}
                : n),
            }));
            if (saved) setFailureNodeId(null);
            return saved;
          }} />
        </Dialog>,
        document.querySelector(".app") ?? document.body,
      )}
    </section>
  );
}
