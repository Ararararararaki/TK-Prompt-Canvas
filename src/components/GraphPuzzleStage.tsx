import {mainTagSource} from "../../shared/prompt-graph";
import WdFilterEditor from "./WdFilterEditor";
import { characterLabel, seriesLabel } from "../../shared/character-localization";
import { StageCardArt, stageCardArt } from "./StageCardArt";
import { ImageTagSourceControl } from "./StageTagFilter";
import { TagSourceEvidence } from "./TagSourceEvidence";
import {sendLayout} from "./Fusion"
import {stageFocusHistory} from "../core/workbench-drop"
import {Stepper,HistoryDrawer,openHistory,type HistoryView} from "./PromptHistory";
import {useHistory,loadHistory,boardKey,imageKey,sameGroup,saveVersion,type PromptHistoryRecord} from "../core/prompt-history";
import { DrawerGrip, FilterMenu, displayName } from "./StudioTools";
import { StageGenerator, useStageResults, useSampling, quickStage } from "./StageGenerator";
import { removeGraphCards } from "../core/prompt-graph";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import {
  Archive,
  ArrowLeftRight,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Expand,
  EyeOff,
  GripVertical,
  History,
  ImagePlus,
  Layers,
  LoaderCircle,
  Play,
  Plus,
  Settings2,
  Sparkles,
  Star,
  Trash2,
  Users,
  Wand2,
  X,
} from "lucide-react";
import {
  graphCharacterGroupsSchema,
  saveGraphPreset,
} from "../../shared/graph-presets";
import { graphRoles, usesLocalTagOutput, type GraphRole } from "../../shared/prompt-graph";
import { isLibraryAsset, type Asset } from "../../shared/model";
import {
  importImages,
  locateAssetInLibrary,
  saveAssetsToLibrary,
} from "../core/actions";
import { importDroppedImages } from "../core/image-drop";
import { presetSaveError, useAi } from "../core/ai";
import {
  addPuzzleParallelGroup,
  applyInstructionPresetToPuzzleGroup,
  applyNodePresetToPuzzleGroup,
  attachCharacterGroupAsParallel,
  attachCharacterGroupToPuzzleGroup,
  attachCharacterToPuzzleGroup,
  attachTextToPuzzleGroup,
  batchCloneGroupToAllBoards,
  batchSyncGroupSetupToBoard,
  clonePuzzleGroupToImage,
  collectReusableGraphNodes,
  detachSourceFromPuzzleGroup,
  ensureGroupGenerationNode,
  ensurePuzzleImageBoard,
  moveOrCopyCharacterBetweenGroups,
  projectPuzzleWorkspace,
  PUZZLE_ZONE_CYCLE,
  removePuzzleGroup,
  removePuzzleBoard,
  setPuzzleEdgeTarget,
  swapPuzzleBoardImage,
  type PuzzleBoard,
  type PuzzleGroup,
} from "../core/graph-puzzle";
import { cancelLocalPromptGraph, updatePromptGraph, usePromptGraphRun } from "../core/prompt-graph";
import { useStore } from "../core/store";
import {
  FILMSTRIP_RANGES,
  usePuzzleStagePreferences,
} from "../core/puzzle-stage-prefs";
import {
  ACCORDION_SPRING,
  characterAccent,
  flyCardToSelector,
  PUZZLE_SPRING,
  SNAP_SPRING,
  usePuzzleBus,
  usePuzzleHistory,
  type ActivePuzzleDrag,
  type ResourcePayload,
} from "../core/workbench-drop";
import CharacterLookup from "./CharacterLookup";
import { roleLabels } from "./graph-roles";
import { IllustrationShelf } from "./IllustrationShelf";
import { StageLibrary, MaterialEditor, payloadFor } from "./StageLibrary";
import GraphInputSwitch from "./GraphInputSwitch";
import { StageLanes, LaneLabel, StagePin } from "./StageLanes";
import { addBlankGroup } from "../core/graph-puzzle";
import {
  slots,
  cardSlot,
  nodeCards,
  presetCard,
  attachCards,
  swapForCard,
  newMaterial,
  recipeOf,
  applyRecipe,
  type Slot,
  type Card,
} from "../core/stage-materials";
import {
  resolveGraphPromptOptions,
  rememberGraphSkill,
  promoteGraphPromptDefaults,
} from "../core/graph-prompt-prefs";
import {
  graphSkillFormatOf,
  GRAPH_SKILLS,
} from "../../shared/graph-prompt-options";
import "./graph-puzzle.css";
import "./stage-library.css";

const QUICK_BAR_KEY = "tk-puzzle-quickbar-v1";
const DOCK_HEIGHT_KEY = "tk-puzzle-dock-height-v1";
const MIN_DOCK_HEIGHT = 72;
const DEFAULT_DOCK_HEIGHT = 158;

function readQuickBarOpen() {
  try {
    return localStorage.getItem(QUICK_BAR_KEY) === "1";
  } catch {
    return true;
  }
}

function clampDockHeight(value: number) {
  const max =
    typeof window !== "undefined"
      ? Math.max(220, Math.min(580, Math.round(window.innerHeight * 0.65)))
      : 560;
  return Math.max(MIN_DOCK_HEIGHT, Math.min(max, Math.round(value)));
}

function readDockHeight() {
  try {
    const raw = Number(localStorage.getItem(DOCK_HEIGHT_KEY));
    if (Number.isFinite(raw) && raw > 0) return clampDockHeight(raw);
  } catch {}
  return DEFAULT_DOCK_HEIGHT;
}

const EMPTY_PINNED: NonNullable<
  ReturnType<typeof useAi.getState>["config"]
>["pinnedCharacters"] = [];
const EMPTY_GROUPS: NonNullable<
  ReturnType<typeof useAi.getState>["config"]
>["graphCharacterGroups"] = [];

export default function GraphPuzzleStage({
  selected,
  inspectorId,historyView,inspector,closeHistory,
  onSelectNode,
  onOpenDetails,
  onRunCard,
  onPreviewAsset,
  onViewFailure,
}: {
  selected: string | null;
  inspectorId?: string;
  historyView?:HistoryView;
  inspector:React.RefObject<HTMLDivElement|null>;
  closeHistory:()=>void;
  onSelectNode: (id: string | null) => void;
  onOpenDetails: (id: string, toggle?: boolean) => void;
  onRunCard: (id: string, force?: boolean) => void;
  onPreviewAsset: (asset: Asset) => void;
  onViewFailure: (id: string) => void;
}) {
  const project = useStore((s) => s.project);
  const statuses = usePromptGraphRun((s) => s.statuses);
  const pinnedRaw = useAi((s) => s.config?.pinnedCharacters);
  const charGroupsRaw = useAi((s) => s.config?.graphCharacterGroups);
  const pinned = pinnedRaw ?? EMPTY_PINNED;
  const charGroups = charGroupsRaw ?? EMPTY_GROUPS;
  const drag = usePuzzleBus((s) => s.drag);
  const pendingAction = usePuzzleBus((s) => s.pendingAction);
  const historyItems = usePuzzleHistory((s) => s.items);
  useEffect(() => usePuzzleHistory.getState().open(project.id), [project.id]);
  const recordHistory = usePuzzleHistory((s) => s.record);
  const clearHistory = usePuzzleHistory((s) => s.clear);
  const stagePrefs = usePuzzleStagePreferences();

  const reducedMotion = project.workspace.motion === "off";
  const springTransition = reducedMotion ? { duration: 0.01 } : PUZZLE_SPRING;
  const accordionTransition = reducedMotion
    ? { duration: 0.01 }
    : ACCORDION_SPRING;

  const projection = useMemo(() => projectPuzzleWorkspace(project), [project]);
  const { boards } = projection;
  const reusableNodes = useMemo(
    () => collectReusableGraphNodes(project, true),
    [project],
  );

  const prefKey = "tk-stage-view-v2:" + project.id;
  const [memory] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(prefKey) || "{}") ?? {};
    } catch {
      return {};
    }
  });
  const [editor, setEditor] = useState<Card | null>(null);
  const [samples, setSamples] = useState<Card[]>([]);
  const [loadedSamples, setLoadedSamples] = useState(false);
  useEffect(() => {
    let alive = true;
    window.desktop
      .illustrations()
      .then((rows) => {
        if (alive)
          setSamples(rows.map(({ card, assets }) => ({ ...card, assets })));
      })
      .catch((e) =>
        useStore
          .getState()
          .notify("读取分类素材失败 " + String(e).slice(0, 140)),
      )
      .finally(() => {
        if (alive) setLoadedSamples(true);
      });
    return () => {
      alive = false;
    };
  }, []);
  const [personalRows, setPersonal] = useState<Card[]>([]);
  const personal = useMemo(
    () =>
      personalRows.map((c) => {
        const used = project.promptGraph.edges.flatMap((e) =>
          e.slot &&
          e.slot !== "replacement" &&
          project.promptGraph.nodes.find((n) => n.id === e.from)?.materialId ===
            c.id
            ? [slots[e.slot]]
            : [],
        );
        return { ...c, categories: [...new Set([...c.categories, ...used])] };
      }),
    [personalRows, project.promptGraph],
  );
  function reloadPersonal() {
    window.desktop
      .personalMaterials()
      .then((rows) =>
        setPersonal(rows.map((x) => ({ ...x.card, assets: x.assets }))),
      )
      .catch((e) => useStore.getState().notify("读取个人库失败 " + String(e)));
  }
  useEffect(reloadPersonal, []);
  const [filter, setFilter] = useState<string>(memory.filter || "全部");
  const [catalogSlot, setCatalogSlot] = useState<Slot | "">("");
  const [extract, setExtract] = useState(!!memory.extract);
  const [pin, setPin] = useState("");
  const historyDialog = useRef<HTMLDialogElement>(null);
  const [autoDress, setAutoDress] = useState(
    () => localStorage.getItem("stage.dress") === "1",
  );
  const [original, setOriginal] = useState(
    () => localStorage.getItem("stage.original") === "1",
  );
  const [menu, setMenu] = useState<{ card: Card; x: number; y: number; hero?: boolean; lane?: Slot } | null>(
    null,
  );
  function context(e: React.MouseEvent, card: Card, lane?: Slot) {
    e.preventDefault();
    e.stopPropagation();
    setMenu({ card, lane, x: e.clientX, y: e.clientY });
  }
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu(null);
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, []);
  function canDeleteCard(c: Card) {
    const current = useStore.getState().project;
    return c.live
      ? current.promptGraph.nodes.some(n => n.id === c.live?.id)
      : c.assets
        ? personalRows.some(row => row.id === c.id)
        : current.materials.some(m => m.id === c.id);
  }
  async function deleteCards(picked: Card[]): Promise<string[]> {
    const wanted = picked.filter(canDeleteCard);
    if (!wanted.length) return [];
    const liveIds = [...new Set(wanted.flatMap(c => c.live ? [c.live.id] : []))];
    const projectIds = [...new Set(wanted.filter(c => !c.live && !c.assets).map(c => c.id))];
    const personalIds = [...new Set(wanted.filter(c => !c.live && c.assets).map(c => c.id))];
    const subject = wanted.length === 1 ? "「" + wanted[0].name + "」" : wanted.length + " 张所选卡片";
    const detail = liveIds.length
      ? "其中 " + liveIds.length + " 个工作流节点及连线会被删除，使用它们的方案会受影响，可撤销。"
      : "已添加到方案的内容保留。";
    if (!window.confirm("删除" + subject + "？" + detail + "\n不会删除原始图片文件。")) return [];
    const done: string[] = [];
    try {
      if (liveIds.length && removeGraphCards(liveIds)) done.push(...liveIds);
      if (projectIds.length) {
        const state = useStore.getState();
        if (state.command({
          kind: "materials",
          materials: state.project.materials.filter(m => !projectIds.includes(m.id)),
        })) done.push(...projectIds);
      }
      for (const id of personalIds) {
        try {
          await window.desktop.removePersonalMaterial(id);
          done.push(id);
        } catch (err) {
          useStore.getState().notify("个人库卡片删除失败：" + String(err));
        }
      }
      if (personalIds.length) reloadPersonal();
      done.forEach(id => usePuzzleHistory.getState().forget(id));
      if (done.length) useStore.getState().notify("已删除 " + done.length + " 张卡片");
    } catch (err) {
      useStore.getState().notify(String(err));
    }
    return done;
  }
  const [filmSearch, setFilmSearch] = useState<string>(memory.search ?? "");
  const [recent, setRecent] = useState<boolean>(!!memory.recent);
  const [visits, setVisits] = useState<string[]>(memory.visits ?? []);
  const film = useRef<HTMLDivElement>(null);
  const cards = useMemo<Card[]>(
    () => [...project.materials, ...nodeCards(project)],
    [project],
  );
  const allCards = useMemo(() => [...cards, ...personal], [cards, personal]);
  const [activeBoardId, setActiveBoardId] = useState<string>(
    () => memory.board ?? boards[0]?.imageNode.id ?? "",
  );
  const [activeGroupByBoard, setActiveGroupByBoard] = useState<
    Record<string, string>
  >(memory.groups ?? {});
  const [quickBarOpen, setQuickBarOpen] = useState(readQuickBarOpen);
  const [dockHeight, setDockHeight] = useState(readDockHeight);

  const [dockTab, setDockTab] = useState<
    "nodes" | "history" | "batch" | "starred" | "personal" | "samples"
  >(memory.tab ?? "nodes");
  useEffect(() => {
    if (dockTab === "samples" && !samples.length && loadedSamples)
      setDockTab("nodes");
  }, [dockTab, samples, loadedSamples]);
  const [batchScope, setBatchScope] = useState<"active" | "board" | "all">(
    "active",
  );
  const [swapFromId, setSwapFromId] = useState("");
  const [swapToId, setSwapToId] = useState("");
  useEffect(()=>{
    const focus=(event:Event)=>{
      const {boardId,groupId}=(event as CustomEvent).detail
      setActiveBoardId(boardId)
      setActiveGroupByBoard(prev=>({...prev,[boardId]:groupId}))
    }
    window.addEventListener("agent:focus",focus)
    return ()=>window.removeEventListener("agent:focus",focus)
  },[])
  useEffect(()=>{
    const focus=stageFocusHistory.get(project.promptGraph)
    if(focus?.boardId&&focus.groupId){
      const {boardId,groupId}=focus
      setActiveBoardId(boardId)
      setActiveGroupByBoard(prev=>({...prev,[boardId]:groupId}))
    }
  },[project.promptGraph])
  const [savingGroupId, setSavingGroupId] = useState<string | null>(null);
  const [savePackName, setSavePackName] = useState("");
  const [savePackBusy, setSavePackBusy] = useState(false);
  const [savePackErr, setSavePackErr] = useState("");
  const [editingTargetKey, setEditingTargetKey] = useState<string | null>(null);
  const [editingTargetText, setEditingTargetText] = useState("");
  const [addingCharGroupId, setAddingCharGroupId] = useState<string | null>(
    null,
  );
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [importingGallery, setImportingGallery] = useState(false);
  const [hotDropKey, setHotDropKey] = useState<string>("");
  const [insertHint, setInsertHint] = useState<{
    groupId: string;
    slot: "chars" | "refs";
    index: number;
  } | null>(null);
  const [pulseGroupId, setPulseGroupId] = useState<string | null>(null);

  const pulseTimer = useRef<number | undefined>(undefined);
  const hoverExpandTimer = useRef<number | undefined>(undefined);
  const hoverExpandTarget = useRef<string>("");

  useEffect(() => {
    void useAi
      .getState()
      .loadConfig()
      .catch(() => {});
  }, []);

  useEffect(() => {
    document.documentElement.style.setProperty(
      "--puzzle-dock-height",
      `${dockHeight}px`,
    );
  }, [dockHeight]);

  // Keep active board valid as boards change.
  const activeBoard: PuzzleBoard | undefined = useMemo(() => {
    if (!boards.length) return undefined;
    return (
      boards.find((b) => b.imageNode.id === activeBoardId) ??
      boards.find((b) =>
        b.groups.some(
          (g) => g.id === selected || g.outputs.some((o) => o.id === selected),
        ),
      ) ??
      boards[0]
    );
  }, [boards, activeBoardId, selected]);

  useEffect(() => {
    if (activeBoard && activeBoard.imageNode.id !== activeBoardId) {
      setActiveBoardId(activeBoard.imageNode.id);
    }
  }, [activeBoard, activeBoardId]);

  const activeGroup: PuzzleGroup | undefined = useMemo(() => {
    if (!activeBoard?.groups.length) return undefined;
    const saved = activeGroupByBoard[activeBoard.imageNode.id];
    return (
      activeBoard.groups.find((g) => g.id === saved) ??
      activeBoard.groups.find((g) => g.id === selected) ??
      activeBoard.groups[0]
    );
  }, [activeBoard, activeGroupByBoard, selected]);

  // 把「当前正在用的方案组」发布到共享总线：粘贴 / 上台新图时据此继承整套设置。
  useEffect(() => {
    usePuzzleBus
      .getState()
      .setActive(activeBoard?.imageNode.id ?? null, activeGroup?.id ?? null);
    if(activeBoard&&activeGroup)stageFocusHistory.set(project.promptGraph,{boardId:activeBoard.imageNode.id,groupId:activeGroup.id})
  }, [activeBoard?.imageNode.id, activeGroup?.id]);

  // 队列显示范围：0 = 全部；否则只显示最近 N 张，当前主图始终保留。
  const historyNames = useMemo(
    () =>
      new Map(
        boards.map((board, index) => {
          const raw = board.asset?.name ?? board.imageNode.label;
          const alias = !board.asset
            ? raw.replace(/^空白创作\s+(\d+)$/, "空白创作 #$1")
            : /^剪贴板[-_ ]+(?:\d{10,}|[a-f0-9]{16,})/i.test(raw)
              ? `剪贴板 #${index + 1}`
              : displayName(raw, "主图");
          return [board.imageNode.id, alias] as const;
        }),
      ),
    [boards],
  );
  const visibleBoards = useMemo(() => {
    const q = filmSearch.trim().toLowerCase();
    let list = boards.filter((b) =>
      [
        historyNames.get(b.imageNode.id),
        b.imageNode.label,
        b.asset?.name,
        ...b.groups.map((g) => g.node.label),
      ]
        .join(" ")
        .toLowerCase()
        .includes(q),
    );
    if (recent)
      list.sort(
        (a, b) =>
          (visits.indexOf(a.imageNode.id) + 1 || 99999) -
          (visits.indexOf(b.imageNode.id) + 1 || 99999),
      );
    const range = stagePrefs.filmstripRange;
    if (range && list.length > range) {
      list = recent ? list.slice(0, range) : list.slice(-range);
      if (!q && activeBoard && !list.includes(activeBoard))
        list.unshift(activeBoard);
    }
    return list;
  }, [
    boards,
    historyNames,
    filmSearch,
    recent,
    visits,
    stagePrefs.filmstripRange,
    activeBoard,
  ]);
  const hiddenBoardCount = filmSearch
    ? 0
    : boards.length - visibleBoards.length;
  useEffect(() => {
    if (film.current) film.current.scrollTop = memory.scroll ?? 0;
  }, [stagePrefs.filmstripCollapsed]);
  useEffect(() => {
    setPin("");
  }, [activeGroup?.id, activeBoard?.asset?.id]);
  useEffect(() => {
    if (
      pin &&
      !activeGroup?.characters.some((c) => c.edgeFrom === pin && !c.disabled)
    )
      setPin("");
  }, [pin, activeGroup]);
  useEffect(() => {
    Object.assign(memory, {
      tab: dockTab,
      board: activeBoardId,
      groups: activeGroupByBoard,
      filter,
      extract,
      search: filmSearch,

      recent,
      visits,
    });
    localStorage.setItem(prefKey, JSON.stringify(memory));
  }, [
    dockTab,
    activeBoardId,
    activeGroupByBoard,
    filter,
    extract,
    filmSearch,

    recent,
    visits,
  ]);
  function revealBoard() {
    setFilmSearch("");
    stagePrefs.update({ filmstripCollapsed: false });
    requestAnimationFrame(() =>
      film.current
        ?.querySelector(".puzzle-film-item.active")
        ?.scrollIntoView({ block: "nearest" }),
    );
  }
  function createBlank() {
    const b = addBlankGroup();
    if (b.groupId) focusBoard(b.boardId, b.groupId);
  }
  function choose(s: Slot) {
    setCatalogSlot(s);
    setFilter(
      cards.some((c) => c.categories.includes(slots[s])) ? slots[s] : "全部",
    );
    setDockTab("nodes");
    if (!quickBarOpen) toggleQuickBar();
  }
  function editById(id: string) {
    const n = project.promptGraph.nodes.find((n) => n.id === id);
    const c = allCards.find((c) => c.id === (n?.materialId ?? id));
    if (c) setEditor(c);
    else onOpenDetails(id);
  }
  function usedCard(c: Card) {
    recordHistory({
      id: "card:" + c.id,
      label: c.name,
      sublabel: c.note || c.categories.join(" / "),
      thumb: stageCardArt(c.assetId, c.characterThumb),
      payload: samples.some((sample) => sample.id === c.id)
        ? { kind: "material", id: "sample:" + c.id, label: c.name, assetId: c.assetId }
        : payloadFor(c),
    });
  }
  function applyCards(
    list: Card[],
    whole = false,
    custom?: { group?: string; slot?: Slot; target?: string },
  ) {
    if (list.some((c) => c.recipe)) {
      if (list.length !== 1) {
        useStore.getState().notify("组合方案请单独套用");
        return;
      }
      const result = applyRecipe(list[0], activeBoard?.imageNode.id);
      if (result) {
        focusBoard(result.boardId, result.id);
        usedCard(list[0]);
      }
      return;
    }
    let ids = custom?.group
      ? [custom.group]
      : whole || batchScope === "board"
        ? (activeBoard?.groups.map((g) => g.id) ?? [])
        : batchScope === "all"
          ? boards.flatMap((b) => b.groups.map((g) => g.id))
          : activeGroup
            ? [activeGroup.id]
            : [];
    if (!ids.length) {
      if (activeBoard) {
        const id = addPuzzleParallelGroup(activeBoard.imageNode.id, "free");
        if (id) {
          ids = [id];
          focusBoard(activeBoard.imageNode.id, id);
        }
      } else {
        const b = addBlankGroup();
        ids = [b.groupId];
        focusBoard(b.boardId, b.groupId);
      }
    }
    if (
      attachCards(
        list,
        ids,
        custom?.slot ?? (catalogSlot || undefined),
        custom?.target,
        extract,
        usedCard,
      )
    ) {
      triggerPulse(ids[0]);
      useStore.getState().notify("已添加到 " + ids.length + " 个方案，可撤销");
    }
  }
  // Keep a stable source independent of the board's mutable anchor. No pixels are copied.
  function heroReference(asset: Asset): Card {
    return {
      ...newMaterial(),
      id: "variant-" + (asset.id.length <= 92 ? asset.id : asset.hash),
      name: displayName(asset.name, "主图").slice(0, 200),
      assetId: asset.id,
      assets: [asset],
      imageInput: true,
    };
  }
  async function imageAction(id:string, op:"copy"|"save"|"reveal"){
    try {
      if(await window.desktop.imageAction(id,op) && op!=="reveal")
        useStore.getState().notify(op==="copy"?"图片已复制":"原图已另存");
    }catch(e){useStore.getState().notify(String(e))}
  }
  function heroMenu(e: React.MouseEvent, asset: Asset) {
    e.preventDefault();
    e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect();
    setMenu({card: heroReference(asset), hero: true,
      x: e.clientX || r.left, y: e.clientY || r.top});
  }
  function useAsBase(card: Card, swap?: string) {
    const asset = [...project.assets, ...(card.assets ?? [])].find(
      (a) => a.id === card.assetId,
    );
    if (!asset) {
      useStore.getState().notify("卡片没有可用原图");
      return;
    }
    if (swap) {
      if (replaceBoard(swap, asset)) usedCard(card);
      return;
    }
    const result = ensurePuzzleImageBoard(asset, "free");
    if (result) {
      focusBoard(result.imageNodeId, result.groupId);
      usedCard(card);
    }
  }
  function notifyInheritedBoard() {
    useStore
      .getState()
      .notify(
        "新主图已继承当前的换人物阵容、参考图、额外修改与扩写设置；不需要可点队列条的「继承」关闭",
      );
  }

  function removeBoard(board: PuzzleBoard) {
    const label = board.asset?.name ?? board.imageNode.label;
    const removed = removePuzzleBoard(board.imageNode.id);
    if (!removed) {
      useStore.getState().notify("这张主图已经不在舞台上了");
      return;
    }
    if (activeBoard?.imageNode.id === board.imageNode.id) setActiveBoardId("");
    usePuzzleBus.getState().setActive(null, null);
    useStore
      .getState()
      .notify(
        `已移除主图「${label}」及其 ${board.groups.length} 个方案组（Ctrl+Z 可撤销）`,
      );
  }

  function focusBoard(boardId: string, groupId?: string) {
    setActiveBoardId(boardId);
    setVisits((v) =>
      [boardId, ...v.filter((i) => i !== boardId)].slice(0, 500),
    );
    revealBoard();
    if (groupId) {
      setActiveGroupByBoard((prev) => ({ ...prev, [boardId]: groupId }));
      onSelectNode(groupId);
    }
  }

  function focusGroup(boardId: string, groupId: string) {
    setActiveGroupByBoard((prev) => ({ ...prev, [boardId]: groupId }));
    onSelectNode(groupId);
  }

  function triggerPulse(groupId: string) {
    window.clearTimeout(pulseTimer.current);
    setPulseGroupId(groupId);
    pulseTimer.current = window.setTimeout(() => setPulseGroupId(null), 460);
  }

  async function resolveGalleryAsset(key: string): Promise<Asset | null> {
    setImportingGallery(true);
    try {
      return await window.desktop.galleryImport(
        key,
        localStorage.getItem("stage.original") !== "1",
      );
    } catch (error) {
      useStore
        .getState()
        .notify(
          "画廊原图加载失败：" +
            (error instanceof Error ? error.message : String(error)).replace(
              /^Error invoking remote method '[^']+': (?:Error: )?/,
              "",
            ),
        );
      return null;
    } finally {
      setImportingGallery(false);
    }
  }

  // Read the mounted snapshot, even if the original project card has since changed.
  function mountedCard(id: string, lane?: string) {
    const c = cards.find(c => c.live?.id === id) ?? nodeCards(project,true).find(c => c.id === id);
    if (!c) return;
    const original = allCards.find(v => v.id === c.live?.materialId);
    return {
      ...c,
      note: original?.note ?? c.note,
      categories: lane ? [lane, ...(original?.categories ?? c.categories)
        .filter(x => !Object.values(slots).some(label => label === x))] : c.categories,
    };
  }
  function laneMenu(e: React.MouseEvent, id: string, slot: Slot) {
    const c = mountedCard(id, slots[slot]);
    if (c) context(e, c, slot);
  }
  async function collectPersonal(list: Card[]) {
    let added = 0, skipped = 0, missingCover = 0;
    const errors: string[] = [];
    for (const c of list) {
      try {
        // A yet-to-run group has no final text to freeze. Keep its editable recipe instead.
        const group = c.live && !c.text.trim()
          ? boards.flatMap(b => b.groups).find(g => g.id === c.id) : undefined;
        const {live, usage, assets, ...card}: Card = group ? recipeOf(project,group) : c;
        if (personalRows.some(v => v.id === card.id)) { skipped++; continue; }
        let saved;
        try {
          saved = await window.desktop.importPersonalMaterial(card);
        } catch (e) {
          if (!card.characterThumb || card.assetId) throw e;
          saved = await window.desktop.importPersonalMaterial({ ...card, characterThumb: undefined });
          missingCover++;
        }
        if (saved) added++;
        else skipped++;
      } catch (err) {
        errors.push(c.name + " · " + String(err));
      }
    }
    if (added || skipped) reloadPersonal();
    useStore.getState().notify([
      added && ("已存入个人库 " + added + " 张"),
      skipped && ("个人库已有 " + skipped + " 张"),
      missingCover && (missingCover + " 张人物封面暂不可用，重新拖入可补图"),
      errors.length && (errors.length + " 张未保存 · " + errors[0]),
      !list.length && "找不到要保存的卡片",
    ].filter(Boolean).join(" · "));
    return !!list.length && !errors.length;
  }
  function collectDrop(d: ResourcePayload) {
    let c: Card | undefined;
    if (d.kind === "character" || d.kind === "character-group") c = presetCard(d);
    else if (d.kind === "group-clone") {
      const group = boards.flatMap(b => b.groups).find(g => g.id === d.groupId);
      if (group) c = recipeOf(project,group);
    } else if (d.kind === "slot-char") c = mountedCard(d.nodeId, slots.character);
    else if (d.kind === "graph-node") c = mountedCard(d.nodeId, d.lane);
    else if (d.kind === "material") c = d.id.startsWith("sample:")
      ? samples.find(v => v.id === d.id.slice(7)) : allCards.find(v => v.id === d.id);
    else if (d.kind === "asset") c = { ...newMaterial(), name:d.asset.name, assetId:d.asset.id, imageInput:true };
    return collectPersonal(c ? [c] : []);
  }
  async function applyPayload(
    payload: ResourcePayload,
    options: {
      intent?: "stage" | "reference" | "attach" | "apply";
      dropZone?: string;
      boardId?: string;
      groupId?: string;
      zoneLabel?: string;
      insertIndex?: number;
      altCopy?: boolean;
    },
  ) {
    if (options.dropZone === "personal") {
      await collectDrop(payload);
      return;
    }
    const targetBoard =
      boards.find((b) => b.imageNode.id === options.boardId) ?? activeBoard;
    let targetGroupId =
      options.groupId ??
      (targetBoard
        ? (activeGroupByBoard[targetBoard.imageNode.id] ??
          targetBoard.groups[0]?.id)
        : undefined) ??
      activeGroup?.id;

    if (
      !targetBoard &&
      !targetGroupId &&
      ["character", "character-group", "prompt-template"].includes(payload.kind)
    ) {
      const b = addBlankGroup();
      if (!b.groupId) return;
      targetGroupId = b.groupId;
      focusBoard(b.boardId, b.groupId);
    }
    // Ensure target board has a group if dropping onto a board with 0 groups
    if (
      !targetGroupId &&
      targetBoard &&
      (payload.kind === "character" ||
        payload.kind === "character-group" ||
        payload.kind === "instruction-preset" ||
        payload.kind === "node-preset" ||
        payload.kind === "prompt-template" ||
        options.dropZone === "refs" ||
        options.intent === "reference")
    ) {
      const created = addPuzzleParallelGroup(
        targetBoard.imageNode.id,
        "free",
        "方案 A",
      );
      if (created) {
        targetGroupId = created;
        focusGroup(targetBoard.imageNode.id, created);
      }
    }

    const zone = options.dropZone;
    if (payload.kind === "material" && payload.id.startsWith("sample:")) {
      const sample = samples.find((s) => "sample:" + s.id === payload.id);
      if (sample && (zone === "img-swap" || zone === "filmstrip-new" || options.intent === "stage")) {
        useAsBase(sample, zone === "img-swap" ? targetBoard?.imageNode.id : undefined);
        return;
      }
      if (sample && zone === "lane" && options.zoneLabel !== cardSlot(sample)) {
        useStore
          .getState()
          .notify("请拖入" + sample.categories[0] + "栏或点卡片加号");
        return;
      }
      if (sample)
        applyCards([sample], false, {
          group: targetGroupId,
          slot: cardSlot(sample),
        });
      return;
    }
    const lane =
      zone === "lane"
        ? (options.zoneLabel as Slot)
        : zone === "chars" || zone === "img-zone"
          ? "character"
          : (payload.kind === "asset" || payload.kind === "gallery") &&
              (zone === "refs" ||
                zone === "open-group" ||
                zone === "collapsed-group" ||
                options.intent === "reference")
            ? "clothes"
            : undefined;
    const card =
      payload.kind === "material"
        ? allCards.find((c) => c.id === payload.id)
        : payload.kind === "graph-node"
          ? cards.find((c) => c.id === payload.nodeId)
          : undefined;
    if (
      zone === "cover" ||
      ((payload.kind === "asset" || payload.kind === "gallery") && lane)
    ) {
      const a =
        payload.kind === "asset"
          ? payload.asset
          : payload.kind === "gallery"
            ? await resolveGalleryAsset(payload.item.key)
            : [...project.assets, ...(card?.assets ?? [])].find(
                (a) => a.id === card?.assetId,
              );
      if (!a || project.id !== useStore.getState().project.id) return;
      if (zone === "cover") {
        window.dispatchEvent(new CustomEvent("stage-cover", { detail: a }));
        return;
      }
      if (payload.kind === "asset" && payload.fromHero) {
        applyCards([heroReference(a)], false, { group: targetGroupId, slot: lane });
        return;
      }
      const existing = cards.find(
        (c) => c.assetId === a.id && c.imageInput && !c.text && !boards.some(b => b.imageNode.id === c.id),
      );
      applyCards(
        [
          existing ?? {
            ...newMaterial(),
            id: a.id,
            name: a.name.slice(0, 200),
            assetId: a.id,
            assets: [a],
            imageInput: true,
          },
        ],
        false,
        {
          group: targetGroupId,
          slot: lane,
          target: zone === "img-zone" ? options.zoneLabel : undefined,
        },
      );
      return;
    }
    if (card) {
      if (
        zone === "img-swap" ||
        (zone === "filmstrip-new" && card.assetId && !card.recipe) ||
        options.intent === "stage"
      )
        useAsBase(
          card,
          zone === "img-swap" ? targetBoard?.imageNode.id : undefined,
        );
      else
        applyCards([card], false, {
          group: targetGroupId,
          slot: lane,
          target: zone === "img-zone" ? options.zoneLabel : undefined,
        });
      return;
    }
    if (payload.kind === "material") {
      useStore.getState().notify("原卡片已移除");
      return;
    }
    if (payload.kind === "graph-node") {
      useStore.getState().notify("原节点已移除或停用");
      return;
    }
    if (payload.kind === "asset" || payload.kind === "gallery") {
      const asset =
        payload.kind === "asset"
          ? payload.asset
          : await resolveGalleryAsset(payload.item.key);
      if (!asset || project.id !== useStore.getState().project.id) return;

      if (options.dropZone === "img-swap" && targetBoard) {
        if (replaceBoard(targetBoard.imageNode.id, asset)) {
          recordHistory({
            id: `asset:${asset.id}`,
            label: asset.name,
            sublabel: `${asset.width}×${asset.height}`,
            thumb: `tkasset://image/${asset.id}`,
            payload: { kind: "asset", asset },
          });
          useStore
            .getState()
            .notify(`已换底图为「${asset.name}」，原有人物阵容已保留`);
          if (targetGroupId) triggerPulse(targetGroupId);
        }
        return;
      }

      const ensured = ensurePuzzleImageBoard(asset, "free");
      if (ensured) {
        if (ensured.inherited) notifyInheritedBoard();
        focusBoard(ensured.imageNodeId, ensured.groupId);
        triggerPulse(ensured.groupId);
        recordHistory({
          id: `asset:${asset.id}`,
          label: asset.name,
          sublabel: `${asset.width}×${asset.height}`,
          thumb: `tkasset://image/${asset.id}`,
          payload: { kind: "asset", asset },
        });
      }
      return;
    }

    if (payload.kind === "character") {
      if (!targetGroupId) {
        useStore.getState().notify("请先从左侧拖入一张图片作为主图舞台");
        return;
      }
      if (
        attachCharacterToPuzzleGroup(targetGroupId, payload.character, {
          replaceTarget: options.zoneLabel,
          insertIndex: options.insertIndex,
        })
      ) {
        if (targetBoard) focusGroup(targetBoard.imageNode.id, targetGroupId);
        triggerPulse(targetGroupId);
        recordHistory({
          id: `char:${payload.character.id}`,
          label: payload.character.name,
          sublabel: seriesLabel(payload.character.series) || "角色",
          accent: characterAccent(payload.character.id),
          thumb: stageCardArt(undefined, payload.character.thumb),
          payload,
        });
      }
      return;
    }

    if (payload.kind === "character-group") {
      if (options.dropZone === "board-new-group" && targetBoard) {
        const created = attachCharacterGroupAsParallel(
          targetBoard.imageNode.id,
          payload.group,
        );
        if (created) {
          focusGroup(targetBoard.imageNode.id, created);
          triggerPulse(created);
          recordHistory({
            id: `pack:${payload.group.id}`,
            label: payload.group.name,
            sublabel: `${payload.group.members.length} 人组合`,
            accent: characterAccent(
              payload.group.members[0]?.character.id ?? payload.group.id,
            ),
            payload,
          });
          useStore
            .getState()
            .notify(`已将「${payload.group.name}」作为新并行组挂载`);
        }
        return;
      }
      if (!targetGroupId) {
        useStore.getState().notify("请先从左侧拖入一张图片作为主图舞台");
        return;
      }
      if (
        attachCharacterGroupToPuzzleGroup(
          targetGroupId,
          payload.group.members,
          {
            forcedTarget: options.zoneLabel,
            insertIndex: options.insertIndex,
          },
        )
      ) {
        if (targetBoard) focusGroup(targetBoard.imageNode.id, targetGroupId);
        triggerPulse(targetGroupId);
        recordHistory({
          id: `pack:${payload.group.id}`,
          label: payload.group.name,
          sublabel: `${payload.group.members.length} 人组合`,
          accent: characterAccent(
            payload.group.members[0]?.character.id ?? payload.group.id,
          ),
          payload,
        });
        useStore.getState().notify(`已整组嵌入「${payload.group.name}」`);
      }
      return;
    }

    if (payload.kind === "slot-char") {
      if (!targetGroupId) {
        if (!options.altCopy) {
          detachSourceFromPuzzleGroup(payload.groupId, payload.nodeId, false);
          useStore.getState().notify(`已移出角色「${payload.label}」`);
        }
        return;
      }
      if (
        moveOrCopyCharacterBetweenGroups(
          payload.groupId,
          payload.nodeId,
          targetGroupId,
          {
            insertIndex: options.insertIndex,
            replaceTarget: options.zoneLabel,
            copy: options.altCopy,
          },
        )
      ) {
        if (targetBoard) focusGroup(targetBoard.imageNode.id, targetGroupId);
        triggerPulse(targetGroupId);
      }
      return;
    }

    if (payload.kind === "group-clone" && options.boardId) {
      const cloned = clonePuzzleGroupToImage(payload.groupId, options.boardId);
      if (cloned) {
        focusBoard(options.boardId, cloned);
        triggerPulse(cloned);
        useStore.getState().notify("已将整套人物组跨图复用至目标主图");
      }
      return;
    }

    if (payload.kind === "instruction-preset") {
      if (!targetGroupId) {
        useStore.getState().notify("请先选定一个拼图方案组");
        return;
      }
      if (applyInstructionPresetToPuzzleGroup(targetGroupId, payload.preset)) {
        triggerPulse(targetGroupId);
        recordHistory({
          id: `instr:${payload.preset.id}`,
          label: payload.preset.name,
          sublabel: "额外修改",
          accent: characterAccent(payload.preset.id),
          payload,
        });
        useStore.getState().notify(`已应用要求预设「${payload.preset.name}」`);
      }
      return;
    }

    if (payload.kind === "node-preset") {
      if (!targetGroupId) {
        useStore.getState().notify("请先选定一个拼图方案组");
        return;
      }
      if (applyNodePresetToPuzzleGroup(targetGroupId, payload.preset)) {
        triggerPulse(targetGroupId);
        recordHistory({
          id: `npreset:${payload.preset.id}`,
          label: payload.preset.name,
          sublabel: "节点预设",
          accent: characterAccent(payload.preset.id),
          payload,
        });
        useStore.getState().notify(`已套用节点预设「${payload.preset.name}」`);
      }
      return;
    }

    if (payload.kind === "prompt-template") {
      if (!targetGroupId) {
        useStore.getState().notify("请先选定一个拼图方案组");
        return;
      }
      if (attachTextToPuzzleGroup(targetGroupId, payload.name, payload.name)) {
        triggerPulse(targetGroupId);
      }
    }
  }

  // Handle quick click-to-fly actions dispatched from Left Library or Quick-Bar.
  const applyRef = useRef(applyPayload);
  applyRef.current = applyPayload;

  useEffect(() => {
    if (!pendingAction) return;
    const action = usePuzzleBus.getState().consumeAction();
    if (!action) return;
    const targetSel =
      action.intent === "stage"
        ? "#puzzle-hero-stage"
        : action.intent === "reference" || action.intent === "apply"
          ? "#puzzle-ref-slot"
          : "#puzzle-char-slot";
    if (action.sourceRect && action.label) {
      flyCardToSelector(
        action.sourceRect,
        targetSel,
        action.label,
        action.accent,
      );
    }
    void applyRef.current(action.payload, { intent: action.intent });
  }, [pendingAction]);

  // Global drop hit-testing when a Puzzle drag is in flight!
  useEffect(() => {
    if (!drag) {
      setHotDropKey("");
      setInsertHint(null);
      window.clearTimeout(hoverExpandTimer.current);
      hoverExpandTarget.current = "";
      return;
    }

    function acceptsZone(payload: ResourcePayload, zoneType: string) {
      if (payload.kind === "asset" && payload.fromHero)
        return ["lane","chars","personal","cover"].includes(zoneType);
      if (zoneType === "personal") return ["group-clone","slot-char","graph-node","material","asset","character","character-group"].includes(payload.kind);
      if (payload.kind === "material" && payload.id.startsWith("sample:"))
        return ["img-swap", "filmstrip-new", "lane", "open-group", "collapsed-group", "refs"].includes(
          zoneType,
        );
      if (
        ["graph-node", "material", "asset", "gallery"].includes(payload.kind) &&
        ["lane", "chars", "cover"].includes(zoneType)
      )
        return true;
      if (
        payload.kind === "material" ||
        (payload.kind === "graph-node" && payload.assetId)
      )
        return [
          "img-zone",
          "img-swap",
          "filmstrip-new",
          "collapsed-group",
          "open-group",
        ].includes(zoneType);
      if (payload.kind === "character" || payload.kind === "slot-char")
        return ["chars", "img-zone", "collapsed-group", "open-group"].includes(
          zoneType,
        );
      if (payload.kind === "graph-node") {
        if (zoneType === "filmstrip-new" && !activeBoard) return true;
        if (payload.category === "character")
          return [
            "chars",
            "img-zone",
            "collapsed-group",
            "open-group",
          ].includes(zoneType);
        if (payload.category === "image")
          return [
            "img-swap",
            "refs",
            "filmstrip-new",
            "collapsed-group",
            "open-group",
          ].includes(zoneType);
        return ["refs", "chars", "collapsed-group", "open-group"].includes(
          zoneType,
        );
      }
      if (payload.kind === "character-group")
        return [
          "chars",
          "img-zone",
          "collapsed-group",
          "open-group",
          "board-new-group",
        ].includes(zoneType);
      if (payload.kind === "asset" || payload.kind === "gallery")
        return [
          "img-swap",
          "refs",
          "filmstrip-new",
          "collapsed-group",
          "open-group",
        ].includes(zoneType);
      if (
        payload.kind === "instruction-preset" ||
        payload.kind === "node-preset" ||
        payload.kind === "prompt-template"
      )
        return ["refs", "collapsed-group", "open-group"].includes(zoneType);
      if (payload.kind === "group-clone") return zoneType === "filmstrip-board";
      return false;
    }

    function computeSlotIndex(zone: HTMLElement, x: number, y: number) {
      const items = [
        ...zone.querySelectorAll<HTMLElement>("[data-puzzle-item]"),
      ];
      const boxes = items.map((el) => el.getBoundingClientRect());
      // Row first, then horizontal midpoint; trailing whitespace still targets
      // the end of that row, not the end of the entire list.
      for (let start = 0; start < boxes.length;) {
        let end = start + 1;
        while (end < boxes.length && Math.abs(boxes[end].top - boxes[start].top) < 3) end++;
        if (end === boxes.length || y < (boxes[end - 1].bottom + boxes[end].top) / 2) {
          for (let i = start; i < end; i++)
            if (x < boxes[i].left + boxes[i].width / 2) return i;
          return end;
        }
        start = end;
      }
      return items.length;
    }

    const onMove = (ev: PointerEvent) => {
      const current = usePuzzleBus.getState().drag;
      if (!current) return;
      const hit = document.elementFromPoint(ev.clientX, ev.clientY);
      if (
        current.payload.kind === "group-clone" &&
        hit?.closest("[data-history-trigger]") &&
        !historyDialog.current?.open
      )
        historyDialog.current?.showModal();
      const zone = hit?.closest<HTMLElement>("[data-puzzle-drop]");
      const zt = zone?.dataset.puzzleDrop ?? "";

      if (zone && acceptsZone(current.payload, zt)) {
        const key = `${zt}:${zone.dataset.boardId ?? ""}:${zone.dataset.groupId ?? ""}:${zone.dataset.zoneLabel ?? ""}`;
        setHotDropKey(key);

        if (zt === "collapsed-group") {
          const gid = zone.dataset.groupId ?? "";
          const bid = zone.dataset.boardId ?? "";
          if (gid && hoverExpandTarget.current !== gid) {
            window.clearTimeout(hoverExpandTimer.current);
            hoverExpandTarget.current = gid;
            hoverExpandTimer.current = window.setTimeout(() => {
              if (bid && gid) {
                setActiveGroupByBoard((prev) => ({ ...prev, [bid]: gid }));
              }
            }, 220);
          }
        } else {
          window.clearTimeout(hoverExpandTimer.current);
          hoverExpandTarget.current = "";
        }

        if (zt === "chars" || zt === "refs") {
          const idx = computeSlotIndex(zone, ev.clientX, ev.clientY);
          setInsertHint({
            groupId: zone.dataset.groupId ?? "",
            slot: zt,
            index: idx,
          });
        } else {
          setInsertHint(null);
        }
      } else {
        setHotDropKey("");
        setInsertHint(null);
        window.clearTimeout(hoverExpandTimer.current);
        hoverExpandTarget.current = "";
      }
    };

    const onUp = (ev: PointerEvent) => {
      const current = usePuzzleBus.getState().drag;
      usePuzzleBus.getState().setDrag(null);
      setHotDropKey("");
      setInsertHint(null);
      window.clearTimeout(hoverExpandTimer.current);
      hoverExpandTarget.current = "";
      if (!current || ev.type === "pointercancel") return;

      const hit = document.elementFromPoint(ev.clientX, ev.clientY);
      const zone = hit?.closest<HTMLElement>("[data-puzzle-drop]");
      const zt = zone?.dataset.puzzleDrop ?? "";

      if (zone && acceptsZone(current.payload, zt)) {
        if (zt === "filmstrip-board") historyDialog.current?.close();
        const insertIndex =
          zt === "chars" || zt === "refs"
            ? computeSlotIndex(zone, ev.clientX, ev.clientY)
            : undefined;
        void applyRef.current(current.payload, {
          dropZone: zt,
          boardId: zone.dataset.boardId || undefined,
          groupId: zone.dataset.groupId || undefined,
          zoneLabel: zone.dataset.zoneLabel || undefined,
          insertIndex,
          altCopy: ev.altKey,
        });
      } else if (current.payload.kind === "slot-char" && !ev.altKey && hit && !hit.closest(".puzzle-dock-head,.puzzle-dock-body")) {
        // Dragging a character chip out into blank space detaches it cleanly!
        void applyRef.current(current.payload, { altCopy: false });
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [Boolean(drag)]);

  function beginLocalDrag(
    event: ReactPointerEvent<HTMLElement>,
    payload: ResourcePayload,
    label: string,
    sublabel?: string,
    accent?: string,
    onClickInstead?: (rect: DOMRect) => void,
    thumb?: string,
  ) {
    const interactive = (event.target as HTMLElement).closest(
      "button, input, select, [data-dock-action]",
    );
    if (
      event.button !== 0 ||
      (interactive && interactive !== event.currentTarget)
    )
      return;
    const startX = event.clientX;
    const startY = event.clientY;
    const rect = event.currentTarget.getBoundingClientRect();
    let moved = false;
    let lastX = startX;
    let tilt = 0;

    const onMove = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6)
        return;
      moved = true;
      const vx = ev.clientX - lastX;
      lastX = ev.clientX;
      tilt += (Math.max(-8, Math.min(8, vx * 0.5)) - tilt) * 0.25;
      usePuzzleBus.getState().setDrag({
        payload,
        label,
        sublabel,
        thumb,
        accent,
        x: ev.clientX,
        y: ev.clientY,
        width: Math.min(200, Math.max(120, rect.width)),
        height: Math.min(64, Math.max(38, rect.height)),
        tilt,
        altKey: ev.altKey,
      });
    };
    const onUp = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if (ev.type !== "pointercancel" && !moved && onClickInstead) onClickInstead(rect);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

  async function saveCurrentGroupAsPack(group: PuzzleGroup) {
    const members = group.characters
      .filter((c) => !!c.character && !c.disabled)
      .map((c) => ({
        character: c.character!,
        replaceTarget: c.replaceTarget || undefined,
      }));
    if (!members.length) {
      setSavePackErr("请先从人物库添加角色，图文卡可以用「存组合」保存");
      return;
    }
    setSavePackBusy(true);
    setSavePackErr("");
    try {
      await useAi
        .getState()
        .savePresetConfig("graphCharacterGroups", (current) =>
          saveGraphPreset(graphCharacterGroupsSchema, current, {
            id: crypto.randomUUID(),
            name: savePackName.trim(),
            members,
          }),
        );
      setSavingGroupId(null);
      setSavePackName("");
      useStore
        .getState()
        .notify(
          "已保存人物组合包，可在底栏速抽条或左侧「人物 / 预设」中随时整组复用",
        );
    } catch (cause) {
      setSavePackErr(presetSaveError(cause));
    } finally {
      setSavePackBusy(false);
    }
  }

  const [copyingRequest,setCopyingRequest]=useState("");
  async function copyAIRequest(group:PuzzleGroup){
    if(copyingRequest)return;
    setCopyingRequest(group.id);
    try{
      const request=await window.desktop.promptGraphCopyRequest(useStore.getState().project,group.id);
      await window.desktop.copyText(request.text);
      useStore.getState().notify("已复制 AI 请求"+(request.wdImages?" · 已附 "+request.wdImages+" 张图的 WD14 标签":"")+(request.missingWd.length?" · 图 "+request.missingWd.join("、")+" 未取得标签，请检查 WD14 模型和图片":"")+(request.images?"；请按文中编号附上 "+request.images+" 张参考图":""));
    }catch(e){useStore.getState().notify("复制 AI 请求失败："+(e instanceof Error?e.message:String(e)))}
    finally{setCopyingRequest("")}
  }

  async function copyPrompt(group: PuzzleGroup) {
    const text = group.text.trim();
    if (!text) return;
    // 走主进程剪贴板通道：渲染层 navigator.clipboard 在未获得焦点 / 无权限时会静默失败
    try {
      await window.desktop.copyText(text);
    } catch (cause) {
      useStore
        .getState()
        .notify(
          "复制失败：" +
            (cause instanceof Error ? cause.message : String(cause)),
        );
      return;
    }
    setCopiedId(group.id);
    window.setTimeout(
      () => setCopiedId((cur) => (cur === group.id ? null : cur)),
      1500,
    );
    useStore.getState().notify("已复制提示词");
  }

  const runs = useStageResults(project);
  const run = activeGroup && runs.items[activeGroup.id];
  const output =
    !pin && run?.selected
      ? project.assets.find((a) => a.id === run.selected)
      : undefined;
  const tracking = run?.preview && !run.failed ? run.job : undefined;
  const frame = useSampling(tracking);
  const [pausedJob,pausePreview] = useState("");
  const live = tracking && !pin && pausedJob !== tracking;
  const samplingImage = live && frame?.image;
  const shown = samplingImage ? undefined : output ?? activeBoard?.asset;
  const [folded, setFolded] = useState("");
  const [expandedResult, setExpandedResult] = useState("");
  function editResult(id: string, manual: string) {
    updatePromptGraph((g) => ({
      ...g,
      nodes: g.nodes.map((n) =>
        n.id === id && n.kind !== "reference"
          ? { ...n, manual: manual || undefined }
          : n,
      ),
    }));
  }
  const history = useHistory();
  const records = history.project===project.id ? history.rows : [];
  useEffect(()=>loadHistory(project.id),[project.id]);
  const versionCounts = useMemo(()=>{
    const counts=new Map<string,number>();
    for(const row of records)counts.set(imageKey(row),(counts.get(imageKey(row))??0)+1);
    return counts;
  },[records]);
  const [points,setPoints]=useState<Record<string,string>>({});
  function protect(b:PuzzleBoard,g:PuzzleGroup){
    const value=g.node.manual??g.text;
    const point=points[JSON.stringify([boardKey(b),g.id])];
    if(value.trim()&&!records.some(r=>(sameGroup(r,b,g)||r.id===point)&&r.promptText===value))
      saveVersion(project,b,g,value,"manual");
  }
  function replaceBoard(id:string,asset:Asset){
    const previous=boards.find(b=>b.imageNode.id===id);
    if(previous?.asset?.id===asset.id)return true;
    if(previous)for(const g of previous.groups)protect(previous,g);
    return swapPuzzleBoardImage(id,asset);
  }
  function recall(b:PuzzleBoard,g?:PuzzleGroup,r?:PromptHistoryRecord){
    const destination=g??b.groups.find(x=>x.id===activeGroupByBoard[b.imageNode.id])??b.groups[0];
    focusBoard(b.imageNode.id,destination?.id);
    if(!r||!destination)return;
    protect(b,destination);
    editResult(destination.id,r.promptText);
    setFolded("");
    setPoints(p=>({...p,[JSON.stringify([boardKey(b),destination.id])]:r.id}));

  }
  const [generator, setGenerator] = useState("");
  const [submitting,setSubmitting]=useState("");
  const groupsPane = useRef<HTMLElement>(null);
  function actionBar(group: PuzzleGroup) {
    if (!activeBoard) return null;
    const isRunning = statuses[group.id]?.state === "running";
    const localRun = statuses[group.id]?.localOnly === true;
    return (
      <div className="puzzle-foot-btns stage-action-bar" role="group" aria-label="当前组合操作">
        <button type="button" className="graph-button stage-jump" title="定位本组最终提示词"
          onClick={() => {
            setFolded("");
            requestAnimationFrame(() => groupsPane.current?.querySelector(".puzzle-track-expanded .puzzle-track-foot")
              ?.scrollIntoView({block:"start"}));
          }}>
          <ChevronDown size={13}/><span>{displayName(group.node.label)}</span>
        </button>
        <button
          type="button"
          className="graph-button"
          disabled={!group.text.trim()}
          onClick={() => void copyPrompt(group)}
        >
          {copiedId === group.id ? (
            <Check size={12} />
          ) : (
            <Copy size={12} />
          )}
          {copiedId === group.id ? "已复制" : "复制"}
        </button>
        <button type="button" className="graph-button" disabled={!!copyingRequest}
          title="复制本组将发送给 AI 的完整提问，含当前要求、素材及预设；按设置附本地 WD14 标签，不调用在线 AI"
          onClick={()=>void copyAIRequest(group)}>
          {copyingRequest===group.id?<LoaderCircle size={12} className="spin"/>:<Copy size={12}/>} 复制 AI 请求
        </button><button className="graph-button" onClick={()=>sendLayout(group.imageNodeId,group.id)}>送到场景排版</button>
        <button
          type="button"
          className="graph-button"
          title="直接使用本组最终提示词和已保存的生图参数提交到 ComfyUI"
          disabled={!!submitting || !!runs.items[group.id]?.job || !(group.node.manual ?? group.text).trim()}
          onClick={()=>void generateNow(group)}
        >
          <Wand2 size={12} /> {submitting===group.id ? "提交中…" : runs.items[group.id]?.job ? "生图中…" : "生图"}
        </button>
        <button type="button" className="graph-button"
          aria-expanded={generator===group.id}
          disabled={!!submitting}
          title="调整生图参数和独立正向词"
          onClick={() =>
            setGenerator(
              generator === group.id ? "" : group.id,
            )
          }
        >
          <Settings2 size={12} /> 生图参数
        </button>
        <button
          type="button"
          className="graph-button graph-primary"
          disabled={isRunning ? !localRun : !!group.problem}
          title={isRunning && localRun ? "取消本地打标" : group.problem ?? "重新组合提示词。WD14 按设置复用分数，导入标签和人物库标签直接读取。"}
          onClick={() => {
            if (isRunning && localRun) {
              void cancelLocalPromptGraph(group.id);
              return;
            }

            if (group.node.manual) {
              if (
                !window.confirm(
                  "重新生成会解除手动锁定并替换当前内容，继续吗？",
                )
              )
                return;
              protect(activeBoard,group);
              editResult(group.id, "");
            }
            setPoints(prev=>({...prev,[JSON.stringify([boardKey(activeBoard),group.id])]:""}));
            onRunCard(
              group.id,
              true,
            );
          }}
        >
          {isRunning ? (
            localRun ? <X size={12} /> : <LoaderCircle size={12} className="spin" />
          ) : (
            <Play size={12} />
          )}
          {isRunning
            ? localRun ? "取消打标" : "生成中…"
            : group.text
              ? "重新生成"
              : "生成提示词"}
        </button>
      </div>
    );
  }
  async function generateNow(group:PuzzleGroup){
    if(submitting || runs.items[group.id]?.job || !activeBoard)return;
    focusGroup(activeBoard.imageNode.id,group.id);
    setSubmitting(group.id);
    try{
      const result=await quickStage(project,group.node.manual ?? group.text);
      runs.update(group.id,{...result,selected:undefined,message:"已提交",failed:false});
    }catch(e){
      useStore.getState().notify(String(e));
      setGenerator(group.id);
    }finally{setSubmitting("")}
  }
  function openGenerateForGroup(group: PuzzleGroup) {
    const genId = ensureGroupGenerationNode(group.id);
    if (genId) onOpenDetails(genId);
  }

  function changeGroupRole(group: PuzzleGroup, role: GraphRole) {
    updatePromptGraph((graph) => ({
      ...graph,
      nodes: graph.nodes.map((n) =>
        n.id === group.id && n.kind === "transform"
          ? {
              ...n,
              role,
              anchorId: role === "replacement" ? group.imageNodeId : undefined,
            }
          : n,
      ),
    }));
  }

  function toggleQuickBar() {
    const next = !quickBarOpen;
    setQuickBarOpen(next);
    try {
      localStorage.setItem(QUICK_BAR_KEY, next ? "1" : "0");
    } catch {}
  }

  function updateDockHeight(next: number) {
    const clamped = clampDockHeight(next);
    setDockHeight(clamped);
    try {
      localStorage.setItem(DOCK_HEIGHT_KEY, String(clamped));
    } catch {}
  }

  function cycleDockHeight() {
    const next =
      dockHeight < 180 ? 220 : dockHeight < 280 ? 340 : DEFAULT_DOCK_HEIGHT;
    updateDockHeight(next);
  }

  const dragPayload = drag?.payload;
  const dragKind = dragPayload?.kind ?? "";
  const roleDrag =
    dragPayload?.kind === "material" &&
    allCards.some(
      (c) =>
        c.id === dragPayload.id && (catalogSlot || cardSlot(c)) === "character",
    );
  const isImageDrag =
    (dragPayload?.kind === "asset" && !dragPayload.fromHero) ||
    dragKind === "gallery" ||
    (!roleDrag &&
      (dragPayload?.kind === "graph-node" ||
        dragPayload?.kind === "material") &&
      !!dragPayload.assetId &&
      !(
        dragPayload.kind === "graph-node" &&
        dragPayload.category === "character"
      ));
  const isCharDrag =
    roleDrag ||
    (dragPayload?.kind === "material" && !dragPayload.assetId) ||
    dragKind === "character" ||
    dragKind === "character-group" ||
    dragKind === "slot-char" ||
    (dragPayload?.kind === "graph-node" &&
      dragPayload.category === "character");

  const usedSourceNodes = useMemo(
    () => reusableNodes.filter((n) => n.usageCount > 0),
    [reusableNodes],
  );
  const effectiveSwapFrom = useMemo(() => {
    if (usedSourceNodes.some((n) => n.nodeId === swapFromId)) return swapFromId;
    return usedSourceNodes[0]?.nodeId ?? "";
  }, [usedSourceNodes, swapFromId]);
  const swapCandidates = useMemo(
    () =>
      allCards
        .filter(
          (c) =>
            !c.recipe &&
            c.id !== effectiveSwapFrom &&
            c.id !==
              project.promptGraph.nodes.find((n) => n.id === effectiveSwapFrom)
                ?.materialId,
        )
        .map((c) => ({
          nodeId: c.id,
          label: c.name,
          roleLabel: c.live ? c.note : c.assets ? "个人库" : "项目卡片",
          card: c,
        })),
    [allCards, effectiveSwapFrom, project.promptGraph],
  );
  const effectiveSwapTo = useMemo(() => {
    if (swapCandidates.some((n) => n.nodeId === swapToId)) return swapToId;
    return swapCandidates[0]?.nodeId ?? "";
  }, [swapCandidates, swapToId]);

  const totalBoardGroups = activeBoard?.groups.length ?? 0;
  const totalStageGroups = boards.reduce((sum, b) => sum + b.groups.length, 0);
  const savedCards = allCards.filter((c) => c.starred || c.recipe);
  const starredCount = charGroups.length + pinned.length + savedCards.length;

  function cycleBatchScope() {
    setBatchScope((cur) =>
      cur === "active" ? "board" : cur === "board" ? "all" : "active",
    );
  }

  function runBatchSwap() {
    if (!effectiveSwapFrom || !effectiveSwapTo) return;
    const targetNode = swapCandidates.find((c) => c.nodeId === effectiveSwapTo);
    if (!targetNode) return;
    const count = swapForCard(effectiveSwapFrom, targetNode.card);
    if (count > 0) {
      usedCard(targetNode.card);
      if (activeGroup) triggerPulse(activeGroup.id);
      useStore
        .getState()
        .notify(
          `已将全图 ${count} 处引用批量替换为「${targetNode?.label ?? "新节点"}」· Ctrl+Z 可撤销`,
        );
    } else {
      useStore.getState().notify("没有可替换的连线（目标已存在或会产生环路）");
    }
  }

  return (
    <div
      className={
        "puzzle-stage" +
        (isImageDrag ? " drag-mode-image" : "") +
        (isCharDrag ? " drag-mode-char" : "")
      }
      data-testid="graph-puzzle-stage"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        // Also accept native desktop image file / web URL drops cleanly!
        if (
          e.dataTransfer.files.length ||
          e.dataTransfer.types.includes("text/uri-list") ||
          e.dataTransfer.types.includes("text/html")
        ) {
          e.preventDefault();
          void importDroppedImages(e.dataTransfer, { x: 0, y: 0 });
        }
      }}
    >
      {historyView && inspector.current && createPortal(
        <HistoryDrawer key={JSON.stringify(historyView)} view={historyView} rows={records} boards={boards}
          board={activeBoard} group={activeGroup} close={closeHistory} settings={()=>activeGroup&&onOpenDetails(activeGroup.id)} go={recall}/>,inspector.current)}
      {editor && (
        <MaterialEditor
          key={editor.id}
          card={editor}
          reload={reloadPersonal}
          close={() => setEditor(null)}
          details={onOpenDetails}
          canRemove={canDeleteCard}
          remove={deleteCards}
        />
      )}
      {/* Main image history */}
      <div className="puzzle-topbar">
        <div className="history-tools">
          <button
            className="graph-button"
            data-history-trigger
            title="展开大图历史，拖动方案到这里可跨图复用"
            onClick={() => {
              historyDialog.current?.showModal();
              if (film.current) film.current.scrollTop = memory.scroll ?? 0;
            }}
          >
            主图历史 {boards.length} ▾
          </button>
          <button onClick={createBlank}>空白创作</button>
          <label title="只影响新添加的角色，同一素材自动加入服装栏并绑定本人">
            <input
              type="checkbox"
              checked={autoDress}
              onChange={(e) => {
                setAutoDress(e.target.checked);
                localStorage.setItem(
                  "stage.dress",
                  e.target.checked ? "1" : "0",
                );
              }}
            />
            角色自带服装
          </label>
          <label title="关闭时优先加载中图，图源未提供时使用原图">
            <input
              type="checkbox"
              checked={original}
              onChange={(e) => {
                setOriginal(e.target.checked);
                localStorage.setItem(
                  "stage.original",
                  e.target.checked ? "1" : "0",
                );
              }}
            />
            画廊用原图
          </label>{" "}
          <button
            type="button"
            data-puzzle-drop="filmstrip-new"
            className={
              "puzzle-film-add" +
              (hotDropKey === "filmstrip-new:::" ? " is-hot" : "")
            }
            onClick={() => void importImages()}
            title="导入本地图片，或直接把左侧「素材 / 画廊」图片拖到这里新增舞台"
          >
            <ImagePlus size={13} />
            <span>{boards.length ? "+ 新增主图" : "选择参考图开始拼图"}</span>
          </button>
        </div>
        <dialog
          className="stage-history"
          aria-label="主图历史"
          ref={historyDialog}
          onClick={(e) => {
            if (e.target === e.currentTarget) historyDialog.current?.close();
          }}
        >
          {" "}
          <div
            className={
              "puzzle-filmstrip" +
              (stagePrefs.filmstripDensity === "compact" ? " is-compact" : "")
            }
            aria-label="舞台图片队列"
          >
            <div className="history-tools">
              <strong>主图历史 {boards.length}</strong>
              <input
                placeholder="搜索主图或方案"
                aria-label="搜索主图"
                value={filmSearch}
                onChange={(e) => setFilmSearch(e.target.value)}
              />
              <select
                className="puzzle-film-range"
                aria-label="历史排序与定位"
                value={recent ? "recent" : "default"}
                onChange={(e) => {
                  if (e.target.value === "locate") revealBoard();
                  else setRecent(e.target.value === "recent");
                }}
              >
                <option value="default">默认顺序</option>
                <option value="recent">最近使用</option>
                <option value="locate">定位当前</option>
              </select>
              <button
                type="button"
                className="puzzle-film-toggle"
                aria-pressed={stagePrefs.filmstripDensity === "compact"}
                aria-label={
                  stagePrefs.filmstripDensity === "compact"
                    ? "切回标准缩略图"
                    : "只显示缩略图，一屏看更多张"
                }
                title={
                  stagePrefs.filmstripDensity === "compact"
                    ? "切回标准缩略图（带名称与组数）"
                    : "紧凑模式：只显示缩略图，一屏能看到更多主图"
                }
                onClick={() =>
                  stagePrefs.update({
                    filmstripDensity:
                      stagePrefs.filmstripDensity === "compact"
                        ? "cozy"
                        : "compact",
                  })
                }
              >
                <Expand size={12} />
              </button>
              {boards.length > 1 && (
                <select
                  className="puzzle-film-range"
                  aria-label="队列显示范围"
                  value={stagePrefs.filmstripRange}
                  title="只影响这里显示多少张主图，主图本身不会被删除"
                  onChange={(event) =>
                    stagePrefs.update({
                      filmstripRange: Number(event.currentTarget.value),
                    })
                  }
                >
                  {FILMSTRIP_RANGES.map((count) => (
                    <option key={count} value={count}>
                      {count ? `最近 ${count} 张` : "全部"}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                className="puzzle-film-toggle"
                aria-pressed={stagePrefs.inheritNewBoard}
                aria-label="新图继承当前方案"
                title={
                  stagePrefs.inheritNewBoard
                    ? "已开启：粘贴 / 上台的新图会继承当前方案的换人物、参考图、额外修改与扩写设置（点一下关闭）"
                    : "已关闭：新图从空白方案开始（点一下开启继承）"
                }
                onClick={() =>
                  stagePrefs.update({
                    inheritNewBoard: !stagePrefs.inheritNewBoard,
                  })
                }
              >
                <Copy size={12} />
                继承
              </button>
              <button
                className="history-close"
                aria-label="关闭主图历史"
                title="关闭主图历史 (Esc)"
                onClick={() => historyDialog.current?.close()}
              >
                <X size={18} />
              </button>
            </div>
            <div
              ref={film}
              className="history-grid"
              onScroll={(e) => {
                memory.scroll = e.currentTarget.scrollTop;
                localStorage.setItem(prefKey, JSON.stringify(memory));
              }}
            >
              {hiddenBoardCount > 0 && (
                <button
                  type="button"
                  className="puzzle-film-more"
                  title={`队列里还有 ${hiddenBoardCount} 张更早的主图；把显示范围改成「全部」即可看到，主图本身没有被删除`}
                  onClick={() => stagePrefs.update({ filmstripRange: 0 })}
                >
                  +{hiddenBoardCount}
                </button>
              )}
              {visibleBoards.map((board) => {
                const isActive =
                  board.imageNode.id === activeBoard?.imageNode.id;
                const dropKey = `filmstrip-board:${board.imageNode.id}::`;
                return (
                  <span
                    key={board.imageNode.id}
                    className={
                      "puzzle-film-cell" +
                      (hotDropKey === dropKey ? " is-hot" : "")
                    }
                  >
                    <button
                      type="button"
                      onContextMenu={e=>{
                        e.preventDefault();historyDialog.current?.close();
                        recall(board);openHistory({tab:"当前主图"});
                      }}
                      data-puzzle-drop="filmstrip-board"
                      data-board-id={board.imageNode.id}
                      className={
                        "puzzle-film-item" +
                        (!board.asset ? " is-placeholder" : "") +
                        (isActive ? " active" : "")
                      }
                      title={`${board.asset?.name ?? board.imageNode.label} · ${board.groups.length} 组并行\n右键查看此图提示词历史 · 把任意方案组的「⠿」拖到这里可跨图复用整套阵容`}
                      onClick={() => {
                        historyDialog.current?.close();
                        focusBoard(
                          board.imageNode.id,
                          activeGroupByBoard[board.imageNode.id] ??
                            board.groups[0]?.id,
                        );
                      }}
                    >
                      {board.asset && (
                        <span className="puzzle-film-thumb">
                          <img
                            src={`tkasset://image/${board.asset.id}`}
                            alt=""
                            draggable={false}
                          />
                        </span>
                      )}
                      <span className="puzzle-film-meta">
                        <strong>{historyNames.get(board.imageNode.id)}</strong>
                        <small>
                          {!board.asset && "无参考图 · "}
                          {board.groups.length} 组并行{" "}
                          {versionCounts.has(boardKey(board)) && <span> · {versionCounts.get(boardKey(board))} 词 </span>}
                          {board.groups.some(
                            (g) => statuses[g.id]?.state === "running",
                          )
                            ? "生成中"
                            : board.groups.some((g) => g.node.lastFailure)
                              ? "失败"
                              : board.groups.some((g) => g.status === "ready")
                                ? "✓"
                                : board.groups.some((g) => g.status === "stale")
                                  ? "待更新"
                                  : ""}
                        </small>
                      </span>
                      {isActive && (
                        <motion.span
                          layoutId="puzzle-film-active-bar"
                          className="puzzle-film-active-bar"
                          transition={springTransition}
                        />
                      )}
                    </button>
                    <button
                      type="button"
                      className="puzzle-film-remove"
                      aria-label={`把主图 ${board.asset?.name ?? board.imageNode.label} 移出舞台`}
                      title="把这张主图连同它的方案组移出舞台（Ctrl+Z 可撤销）"
                      onClick={(event) => {
                        event.stopPropagation();
                        removeBoard(board);
                      }}
                    >
                      <X size={10} />
                    </button>
                  </span>
                );
              })}
            </div>
          </div>
        </dialog>
        {menu &&
          createPortal(
            <div
              className="stage-menu-shade"
              onPointerDown={() => setMenu(null)}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu(null);
              }}
            >
              <div
                className="stage-menu"
                role="menu"
                style={{
                  left: Math.max(0, Math.min(menu.x, innerWidth - 190)),
                  top: Math.max(0, Math.min(menu.y, innerHeight - 410)),
                }}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => setMenu(null)}
              >
                {menu.card.assetId && <>
                  <button onClick={()=>void imageAction(menu.card.assetId!,"copy")}>复制图片</button>
                  <button onClick={()=>void imageAction(menu.card.assetId!,"save")}>另存原图</button>
                  <button onClick={()=>void imageAction(menu.card.assetId!,"reveal")}>打开文件位置</button>
                </>}
                {menu.hero && <label title="关闭时随最终提示词一次反推。开启后新加入的参考会先按用途单独提取，可能额外调用模型。" onClick={e => e.stopPropagation()}>
                  <input type="checkbox" checked={extract} onChange={e => setExtract(e.target.checked)} />
                  新图单独提取
                </label>}
                {menu.hero && <small className="muted">{extract ? "生成时分步反推，可能额外计费" : "生成时合并反推，不另发请求"}</small>}
                {!menu.card.assets && <button onClick={() => void collectPersonal([menu.card])}>存入个人库</button>}
                {!menu.hero && (menu.lane || allCards.some(c => c.id === menu.card.id)) &&
                  <button onClick={() => menu.lane ? editById(menu.card.id) : setEditor(menu.card)}>编辑卡片</button>}
                {!menu.lane && (menu.card.recipe ? (
                  <button onClick={() => applyCards([menu.card])}>
                    作为并行方案加入
                  </button>
                ) : (
                  (Object.keys(slots) as Slot[]).map((slot) => (
                    <button
                      key={slot}
                      onClick={() =>
                        applyCards([menu.card], false, {
                          slot,
                          group: activeGroup?.id,
                        })
                      }
                    >
                      加入{slots[slot]}
                    </button>
                  ))
                ))}
                {!menu.hero && menu.card.assetId && (
                  <button onClick={() => useAsBase(menu.card)}>用作主图</button>
                )}
                {!menu.hero && menu.card.assetId && activeBoard && (
                  <button
                    onClick={() =>
                      useAsBase(menu.card, activeBoard.imageNode.id)
                    }
                  >
                    替换当前主图
                  </button>
                )}
                {!menu.hero && !menu.lane && canDeleteCard(menu.card) && <button
                  style={{ color: "var(--danger)" }}
                  onClick={() => void deleteCards([menu.card])}
                >
                  {menu.card.live ? "删除工作流节点" : "删除卡片"}
                </button>}
              </div>
            </div>,
            document.querySelector(".app") ?? document.body,
          )}
        {importingGallery && (
          <span className="puzzle-busy-pill" role="status">
            <LoaderCircle size={12} className="spin" /> 载入画廊图片…
          </span>
        )}
      </div>

      {/* Center Stage */}
      {!activeBoard ? (
        <div className="puzzle-empty" data-puzzle-drop="filmstrip-new">
          <div className="puzzle-empty-card">
            <Sparkles size={26} />
            <h3>选择主图，或从空白画面开始</h3>
            <p>拖入素材卡开始组合，也可以直接粘贴图片。</p>
            <div className="puzzle-empty-actions">
              <button
                type="button"
                className="graph-button graph-primary"
                onClick={() => void importImages()}
              >
                <ImagePlus size={14} /> 导入本地图片
              </button>
              <button
                type="button"
                className="graph-button"
                onClick={createBlank}
              >
                <Plus size={14} /> 新建空白方案
              </button>
            </div>
          </div>
        </div>
      ) : (
        <LayoutGroup
          key={activeBoard.imageNode.id}
          id={`puzzle-board-${activeBoard.imageNode.id}`}
        >
          <div className="puzzle-main-grid">
            {/* Left Column: Hero Image Stage */}
            <section className="puzzle-hero-col" aria-label="主图舞台">
              {activeGroup && run && (
                <div className="history-tools stage-switch">
                  <button
                    aria-pressed={!output && !live}
                    onClick={() => {
                      pausePreview(tracking || "");
                      runs.update(activeGroup.id, { selected: undefined });
                    }}
                  >
                    主图
                  </button>
                  {tracking && <button aria-pressed={!!live} onClick={()=>{pausePreview("");setPin("")}}>
                    {frame?.node==="106"?"二采":frame?.node==="3"?"首采":"采样预览"}
                    {frame?.total ? " "+frame.step+" / "+frame.total : ""}
                  </button>}
                  {run.images?.map(
                    (a, i) =>
                      project.assets.some((x) => x.id === a) && (
                        <button
                          key={a}
                          aria-pressed={output?.id === a}
                          onClick={() => {
                            setPin("");
                            pausePreview(tracking || "");
                            runs.update(activeGroup.id, { selected: a });
                          }}
                        >
                          生成图 {i + 1}
                        </button>
                      ),
                  )}
                  <span title={run.message}>{live && frame?.offline ? "预览重连中，出图不受影响" : live && frame?.total ? frame.image ? "采样预览 · 非最终画质" : "等待预览图" : run.message}</span>
                  {run.failed && (
                    <>
                      <button
                        onClick={() =>
                          runs.update(activeGroup.id, { failed: false })
                        }
                      >
                        重试回收
                      </button>
                      <button
                        title="不取消 ComfyUI 队列中的任务"
                        onClick={() =>
                          runs.update(activeGroup.id, {
                            job: undefined,
                            failed: false,
                            message: "已停止跟踪",
                          })
                        }
                      >
                        停止跟踪
                      </button>
                    </>
                  )}
                </div>
              )}{" "}
              <div
                id="puzzle-hero-stage"
                className="puzzle-hero-frame"
                onDoubleClick={() => shown && onPreviewAsset(shown)}
              >
                {samplingImage ? <img src={samplingImage} alt="实时采样预览" draggable={false}/> : shown ? (
                  <img
                    src={`tkasset://image/${shown.id}`}
                    alt={shown.name}
                    draggable={false}
                    style={{cursor: pin ? "crosshair" : "grab", touchAction:"none"}}
                    title="拖到任意栏目作参考 · 右键选择用途 · 双击预览"
                    onContextMenu={e => !pin && heroMenu(e,shown)}
                    onPointerDown={e => {
                      if (pin) return;
                      beginLocalDrag(e,{kind:"asset",asset:shown,fromHero:true},displayName(shown.name,"主图"),
                        extract ? "生成时按栏目单独提取" : "拖到任意栏目 · 生成时合并反推",undefined,undefined,"tkasset://image/"+shown.id);
                    }}
                  />
                ) : (
                  <div className="puzzle-hero-missing">
                    <ImagePlus size={24} />
                    <span>
                      {activeGroup?.node.blankBoardId
                        ? "自由组合 · 可拖入主图"
                        : "素材未载入"}
                    </span>
                  </div>
                )}

                {!samplingImage && !output && activeGroup && activeBoard.asset && (
                  <StagePin
                    group={activeGroup}
                    assetId={activeBoard.asset.id}
                    mode={pin}
                    done={() => setPin("")}
                  />
                )}
                {pin && (
                  <button className="pin-tip" onClick={() => setPin("")}>
                    点击原图中的人物定位 · 取消
                  </button>
                )}
                {/* Bottom live character zone badges */}
                {!samplingImage && !output &&
                  activeGroup &&
                  activeGroup.characters.length > 0 && (
                    <div className="puzzle-hero-badges" aria-hidden="true">
                      {(["左侧", "居中", "右侧"] as const).map((zone) => {
                        const items = activeGroup.characters.filter(
                          (c) => !c.disabled && c.replaceTarget === zone,
                        );
                        return (
                          <div key={zone} className="puzzle-hero-badge-col">
                            {items.map((c) => (
                              <span
                                key={c.edgeFrom}
                                className="puzzle-hero-badge"
                              >
                                <i
                                  style={{
                                    background: characterAccent(
                                      c.character?.id ?? c.edgeFrom,
                                    ),
                                  }}
                                />
                                {activeGroup.characters.indexOf(c) + 1}{" "}
                                {displayName(c.label)}
                              </span>
                            ))}
                          </div>
                        );
                      })}
                    </div>
                  )}

                {/* Context Overlay 1: Character/Pack drag -> L / C / R magnetic zones */}
                <div className="puzzle-hero-overlay puzzle-overlay-chars">
                  {(["左侧", "居中", "右侧"] as const).map((zone) => {
                    const key = `img-zone:${activeBoard.imageNode.id}:${activeGroup?.id ?? ""}:${zone}`;
                    return (
                      <div
                        key={zone}
                        data-puzzle-drop="img-zone"
                        data-board-id={activeBoard.imageNode.id}
                        data-group-id={activeGroup?.id ?? ""}
                        data-zone-label={zone}
                        className={
                          "puzzle-zone-tile" +
                          (hotDropKey === key ? " is-hot" : "")
                        }
                      >
                        <strong>放入{zone}</strong>
                        <span>自动记站位</span>
                      </div>
                    );
                  })}
                </div>

                {/* Context Overlay 2: Image drag -> Replace base image preserving all groups */}
                <div className="puzzle-hero-overlay puzzle-overlay-swap">
                  <div
                    data-puzzle-drop="img-swap"
                    data-board-id={activeBoard.imageNode.id}
                    className={
                      "puzzle-zone-tile puzzle-swap-tile" +
                      (hotDropKey === `img-swap:${activeBoard.imageNode.id}::`
                        ? " is-hot"
                        : "")
                    }
                  >
                    <strong>
                      松手替换主图（保留全部 {activeBoard.groups.length}{" "}
                      组人物）
                    </strong>
                    <span>也可拖入右侧指定栏目</span>
                  </div>
                </div>

                {shown && (
                  <button
                    type="button"
                    className="puzzle-hero-zoom"
                    aria-label="放大查看主图"
                    title="放大查看原图"
                    onClick={() => onPreviewAsset(shown!)}
                  >
                    <Expand size={13} />
                  </button>
                )}
              </div>
              <div className="puzzle-hero-foot">
                <div className="puzzle-hero-info">
                  <strong title={shown?.name ?? activeBoard.imageNode.label}>
                    {displayName(
                      samplingImage ? "采样预览" : shown?.name ?? activeBoard.imageNode.label,
                      "主图",
                    )}
                  </strong>
                  <small>
                    {samplingImage ? "中间帧不保存" : shown ? `${shown.width} × ${shown.height}` : "未关联图片"}{" "}
                    · 拖左侧图可一键换底
                  </small>
                </div>
                <div className="puzzle-hero-btns">
                  {shown && <button className="graph-button" title="复制当前图片到剪贴板" onClick={()=>void imageAction(shown.id,"copy")}><Copy size={13}/>复制图片</button>}
                  {shown && <button className="graph-button" title={extract ? "拖到栏目，生成时单独提取，可能额外调用模型" : "拖到任意栏目，生成时合并反推。点击选择用途"}
                    onClick={e => heroMenu(e,shown)}><GripVertical size={13}/>作参考</button>}
                  {shown && (
                    <button
                      type="button"
                      className="graph-button"
                      title={
                        isLibraryAsset(shown)
                          ? "在左侧项目素材中定位"
                          : "将此主图存入项目素材"
                      }
                      onClick={() => {
                        if (!shown) return;
                        if (isLibraryAsset(shown))
                          locateAssetInLibrary(shown.id);
                        else saveAssetsToLibrary([shown.id]);
                      }}
                    >
                      <Archive size={12} />
                      {isLibraryAsset(shown) ? "已存" : "存素材"}
                    </button>
                  )}
                  <button
                    type="button"
                    data-puzzle-drop="board-new-group"
                    data-board-id={activeBoard.imageNode.id}
                    className={
                      "graph-button graph-primary" +
                      (hotDropKey ===
                      `board-new-group:${activeBoard.imageNode.id}::`
                        ? " is-hot"
                        : "")
                    }
                    title="为这张主图添加独立方案，也可拖入角色组合"
                    onClick={() => {
                      const created = addPuzzleParallelGroup(
                        activeBoard.imageNode.id,
                        "free",
                      );
                      if (created) {
                        focusGroup(activeBoard.imageNode.id, created);
                        triggerPulse(created);
                      }
                    }}
                  >
                    <Plus size={13} /> 新增并行组
                  </button>
                </div>
              </div>
            </section>

            {/* Right Column: Accordion Parallel Groups */}
            <div className="stage-action-column">
            <section ref={groupsPane}
              className="puzzle-groups-col"
              aria-label="作用在此图的并行人物组"
            >
              {activeBoard.groups.length === 0 && (
                <div className="puzzle-no-groups">
                  <p>这张主图还没有方案</p>
                  <button
                    type="button"
                    className="graph-button graph-primary"
                    onClick={() => {
                      const created = addPuzzleParallelGroup(
                        activeBoard.imageNode.id,
                        "free",
                        "方案 A",
                      );
                      if (created)
                        focusGroup(activeBoard.imageNode.id, created);
                    }}
                  >
                    <Plus size={13} /> 添加第一组人物方案
                  </button>
                </div>
              )}

              <AnimatePresence initial={false}>
                {activeBoard.groups.map((group) => {
                  const expanded = group.id === activeGroup?.id;
                  const run = statuses[group.id];
                  const isRunning = run?.state === "running";
                  const localOnly = usesLocalTagOutput(project,group.node);
                  const failure = group.node.lastFailure;
                  const collapseDropKey = `collapsed-group:${activeBoard.imageNode.id}:${group.id}:`;
                  const charsDropKey = `chars:${activeBoard.imageNode.id}:${group.id}:`;

                  if (!expanded) {
                    return (
                      <motion.div
                        key={group.id}
                        layout
                        transition={accordionTransition}
                        data-puzzle-drop="collapsed-group"
                        data-board-id={activeBoard.imageNode.id}
                        data-group-id={group.id}
                        className={
                          "puzzle-track-collapsed" +
                          (group.characters.length ? " has-chars" : "") +
                          (hotDropKey === collapseDropKey ? " is-hot" : "") +
                          (pulseGroupId === group.id ? " is-pulse" : "")
                        }
                        onClick={() =>
                          focusGroup(activeBoard.imageNode.id, group.id)
                        }
                      >
                        <span
                          className="puzzle-drag-handle"
                          title="拖到个人库保存组合，或拖到顶部另一张图片复用整组人物！"
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            beginLocalDrag(
                              e,
                              {
                                kind: "group-clone",
                                groupId: group.id,
                                title: group.node.label,
                              },
                              `跨图复用 · ${group.node.label}`,
                              `${group.characters.length} 位角色 · 拖到顶部其他主图`,
                            );
                          }}
                        >
                          <GripVertical size={13} />
                        </span>
                        <strong className="puzzle-track-title">
                          {displayName(group.node.label)}
                        </strong>
                        <div className="puzzle-track-chips">
                          {group.characters.length ? (
                            group.characters.map((c) => (
                              <span
                                key={c.edgeFrom}
                                className="puzzle-mini-chip"
                                data-paused={c.disabled}
                              >
                                {c.disabled && <EyeOff size={12} />}
                                <i
                                  style={{
                                    background: characterAccent(
                                      c.character?.id ?? c.edgeFrom,
                                    ),
                                  }}
                                />
                                {displayName(c.label)}
                              </span>
                            ))
                          ) : (
                            <span className="puzzle-track-empty">
                              空槽 · 拖卡片悬停自动展开
                            </span>
                          )}
                        </div>
                        <span
                          className={
                            "puzzle-status-dot" +
                            (isRunning
                              ? " running"
                              : group.status === "ready"
                                ? " ready"
                                : "")
                          }
                        >
                          {isRunning
                            ? "生成中…"
                            : group.status === "ready"
                              ? "已出词"
                              : "展开"}
                        </span>
                        <ChevronRight size={14} className="muted" />
                      </motion.div>
                    );
                  }

                  return (
                    <motion.article
                      key={group.id}
                      layout
                      transition={accordionTransition}
                      data-puzzle-drop="open-group"
                      data-board-id={activeBoard.imageNode.id}
                      data-group-id={group.id}
                      aria-label={`拼图方案组 ${group.node.label}`}
                      className={
                        "puzzle-track-expanded" +
                        (pulseGroupId === group.id ? " is-pulse" : "")
                      }
                    >
                      <header className="puzzle-track-head">
                        <span
                          className="puzzle-drag-handle"
                          title="拖到个人库保存组合，或拖到顶部另一张图片复用整组人物与参考！"
                          onPointerDown={(e) =>
                            beginLocalDrag(
                              e,
                              {
                                kind: "group-clone",
                                groupId: group.id,
                                title: group.node.label,
                              },
                              `跨图复用 · ${group.node.label}`,
                              `${group.characters.length} 位角色 · 拖到顶部其他主图`,
                            )
                          }
                        >
                          <GripVertical size={13} />
                        </span>
                        {group.node.kind === "transform" && (
                          <select
                            className="puzzle-role-select"
                            aria-label="方案组处理方式"
                            value={group.node.role}
                            onChange={(e) =>
                              changeGroupRole(
                                group,
                                e.currentTarget.value as GraphRole,
                              )
                            }
                          >
                            {(
                              [
                                "replacement",
                                ...graphRoles.filter(
                                  (r) => r !== "replacement",
                                ),
                              ] as GraphRole[]
                            ).map((r) => (
                              <option key={r} value={r}>
                                {r === "free" ? "组合创作" : roleLabels[r]}
                              </option>
                            ))}
                          </select>
                        )}
                        <div
                          className="studio-group-title"
                          title={group.node.label}
                        >
                          <span aria-hidden="true">
                            {displayName(group.node.label, "方案")}
                          </span>
                          <input
                            className="puzzle-group-name-input"
                            aria-label="方案组名称"
                            value={group.node.label}
                            onFocus={(e) => e.currentTarget.select()}
                            maxLength={200}
                            onChange={(e) => {
                              const val = e.currentTarget.value;
                              updatePromptGraph((graph) => ({
                                ...graph,
                                nodes: graph.nodes.map((n) =>
                                  n.id === group.id ? { ...n, label: val } : n,
                                ),
                              }));
                            }}
                          />
                        </div>
                        <select
                          aria-label="切换预设组合"
                          title="替换当前方案，可撤销"
                          style={{ maxWidth: 130 }}
                          value=""
                          onChange={(e) => {
                            const card = allCards.find(
                              (c) => c.recipe && c.id === e.target.value,
                            );
                            if (
                              card &&
                              activeBoard &&
                              applyRecipe(
                                card,
                                activeBoard.imageNode.id,
                                group.id,
                              )
                            ) {
                              focusBoard(activeBoard.imageNode.id, group.id);
                              usedCard(card);
                            }
                          }}
                        >
                          <option value="">切换组合</option>
                          {allCards
                            .filter((c) => c.recipe)
                            .map((c) => (
                              <option key={c.id} value={c.id}>
                                {displayName(c.name)}
                              </option>
                            ))}
                        </select>
                        <div className="puzzle-head-actions">
                          {localOnly ? (
                            <button
                              type="button"
                              className="graph-button"
                              aria-label="仅标签"
                              title="调整本地打标设置"
                              onClick={() => onOpenDetails(group.id, true)}
                            >仅标签</button>
                          ) : inspectorId !== group.id && (
                            <select
                              className="puzzle-role-select"
                              aria-label="方案 Skill"
                              title="扩写 Skill"
                              value={
                                typeof resolveGraphPromptOptions(
                                  group.node.promptOptions,
                                ).skill === "object"
                                  ? "custom"
                                  : String(
                                      resolveGraphPromptOptions(
                                        group.node.promptOptions,
                                      ).skill ?? "caption",
                                    )
                              }
                              onChange={(e) => {
                                if (e.target.value === "custom") {
                                  onOpenDetails(group.id);
                                  return;
                                }
                                const skill = e.target.value as
                                  "caption" | "tags" | "layout";
                                const options = {
                                  ...resolveGraphPromptOptions(
                                    group.node.promptOptions,
                                  ),
                                  skill,
                                };
                                rememberGraphSkill(skill);
                                if (!group.node.promptOptions)
                                  promoteGraphPromptDefaults(options);
                                else
                                  updatePromptGraph((g) => ({
                                    ...g,
                                    nodes: g.nodes.map((n) =>
                                      n.id === group.id
                                        ? { ...n, promptOptions: options }
                                        : n,
                                    ),
                                  }));
                              }}
                            >
                              {GRAPH_SKILLS.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.name}
                                </option>
                              ))}
                              <option value="custom">自定义 Skill</option>
                            </select>
                          )}
                          <button
                            type="button"
                            className="graph-button"
                            aria-label="设置"
                            aria-expanded={inspectorId === group.id}
                            title="打开高级侧栏：WD14 / Skill / 模型 / 输出尺寸 / 节点预设"
                            onClick={() => onOpenDetails(group.id, true)}
                          >
                            <Settings2 size={12} /> 设置 / 模型
                          </button>
                          <FilterMenu label="方案更多操作" actions count={0}><button className="graph-button" onClick={()=>sendLayout(group.imageNodeId,group.id)}>送到场景排版</button>
                            <button className="graph-button" title="保留所有槽位、隐藏状态及绑定，不含主图和本次要求"
                              onClick={() => void collectPersonal([recipeOf(project, group)])}>
                              存组合到个人库
                            </button>
                            <button
                              className="graph-button"
                              title="保存整套方案到项目素材库，排除主图及本次要求"
                              onClick={() =>
                                setEditor(recipeOf(project, group))
                              }
                            >
                              存组合
                            </button>
                            <button
                              type="button"
                              className="graph-button"
                              disabled={
                                !group.characters.some(
                                  (c) => c.character && !c.disabled,
                                )
                              }
                              title="只保存已启用的人物库角色。要连同隐藏卡片一起保存，请用「存组合」"
                              onClick={() => {
                                setSavePackErr("");
                                setSavePackName(group.node.label.slice(0, 24));
                                setSavingGroupId(
                                  savingGroupId === group.id ? null : group.id,
                                );
                              }}
                            >
                              <BookmarkPlus size={12} /> 存为人物组
                            </button>
                            <button
                              className="graph-button"
                              title="跳到最终提示词"
                              aria-label="跳到最终提示词"
                              onClick={(event) => {
                                const trigger = event.currentTarget;
                                setFolded("");
                                requestAnimationFrame(() => {
                                  const output = trigger
                                    .closest("article")
                                    ?.querySelector<HTMLTextAreaElement>(
                                      ".studio-output",
                                    );
                                  output?.focus({ preventScroll: true });
                                  output?.closest("footer")?.scrollIntoView({
                                    block: "start",
                                    behavior: reducedMotion
                                      ? "instant"
                                      : "smooth",
                                  });
                                });
                              }}
                            >
                              <ChevronDown size={13} />
                              出词区
                            </button>
                            <button
                              className="graph-button"
                              onClick={() =>
                                setFolded(folded === group.id ? "" : group.id)
                              }
                            >
                              {folded === group.id
                                ? "显示出词区"
                                : "折叠出词区"}
                            </button>
                            <button
                              type="button"
                              className="graph-button remove-group"
                              aria-label={`移除方案组 ${group.node.label}`}
                              title="移除此并行方案组（保留原图，Ctrl+Z 可撤销）"
                              onClick={() => removePuzzleGroup(group.id)}
                            >
                              <X size={13} /> 关闭组
                            </button>
                          </FilterMenu>
                        </div>
                      </header>
                      {savingGroupId === group.id && (
                        <div className="puzzle-save-pack-row">
                          <input
                            aria-label="人物组合名称"
                            placeholder="给这组人物起个名字…"
                            value={savePackName}
                            maxLength={120}
                            disabled={savePackBusy}
                            autoFocus
                            onChange={(e) =>
                              setSavePackName(e.currentTarget.value)
                            }
                            onKeyDown={(e) => {
                              if (e.key === "Enter")
                                void saveCurrentGroupAsPack(group);
                              if (e.key === "Escape") setSavingGroupId(null);
                            }}
                          />
                          <button
                            type="button"
                            className="graph-button graph-primary"
                            disabled={savePackBusy || !savePackName.trim()}
                            onClick={() => void saveCurrentGroupAsPack(group)}
                          >
                            保存组合
                          </button>
                          <button
                            type="button"
                            className="graph-button"
                            onClick={() => setSavingGroupId(null)}
                          >
                            取消
                          </button>
                          {savePackErr && (
                            <small className="graph-preset-error" role="alert">
                              {savePackErr}
                            </small>
                          )}
                        </div>
                      )}
                      <div className="stage-composition-options"><ImageTagSourceControl groupId={group.id} compact/>
                        {localOnly && mainTagSource(project.promptGraph,group.node)!=="imported" && <WdFilterEditor value={group.node.wdFilter}
                          change={wdFilter=>updatePromptGraph(g=>({...g,nodes:g.nodes.map(n=>n.id===group.id&&(n.kind==="combine"||n.kind==="transform")?{...n,wdFilter}:n)}))}/>}
                      </div>
                      {/* Character Tag Cards Slot */}
                      <div
                        id="puzzle-char-slot"
                        data-puzzle-drop="chars"
                        data-board-id={activeBoard.imageNode.id}
                        data-group-id={group.id}
                        className={
                          "puzzle-slot puzzle-char-slot" +
                          (hotDropKey === charsDropKey ? " is-hot" : "")
                        }
                      >
                        <div className="stage-cast-head">
                        <LaneLabel
                          group={group}
                          slot="character"
                          choose={choose}
                        />
                          <button
                            type="button"
                            className="puzzle-inline-add-char"
                            title="直接搜索添加角色"
                            onClick={() =>
                              setAddingCharGroupId(
                                addingCharGroupId === group.id
                                  ? null
                                  : group.id,
                              )
                            }
                          >
                            <Plus size={12} /> 搜角色
                          </button>
                        </div>
                        <div className="puzzle-slot-chips">
                          {group.characters.length === 0 && (
                            <span className="puzzle-slot-placeholder">
                              拖入角色，或拖到主图上指定左右
                            </span>
                          )}
                          {group.characters.map((item, index) => {
                            const accent = characterAccent(
                              item.character?.id ?? item.edgeFrom,
                            );
                            const thumb =
                              item.node.coverAssetId ??
                              cards.find((c) => c.id === item.edgeFrom)
                                ?.assetId;
                            const editKey = `${group.id}:${item.edgeFrom}`;
                            const isEditing = editingTargetKey === editKey;
                            const showInsertBefore =
                              insertHint?.groupId === group.id &&
                              insertHint.slot === "chars" &&
                              insertHint.index === index;
                            return (
                              <div
                                key={item.edgeFrom}
                                className="puzzle-chip-wrap"
                              >
                                {showInsertBefore && (
                                  <span className="puzzle-insert-pill">
                                    松手嵌入
                                  </span>
                                )}
                                <motion.div
                                  layout
                                  initial={
                                    reducedMotion
                                      ? false
                                      : { scale: 0.84, opacity: 0.4 }
                                  }
                                  animate={{ scale: 1, opacity: 1 }}
                                  exit={
                                    reducedMotion
                                      ? undefined
                                      : { scale: 0.84, opacity: 0 }
                                  }
                                  transition={SNAP_SPRING}
                                  data-puzzle-item="char"
                                  className="puzzle-char-chip"
                                  data-paused={item.disabled}
                                  onContextMenu={e => laneMenu(e,item.edgeFrom,"character")}
                                  title={`${item.label}${item.character?.id ? `\n${item.character.id}` : ""}\n单击编辑原卡；拖动排序或跨组迁移（按住 Alt 复制），拖到个人库保存副本，拖出空白处断开`}
                                  onPointerDown={(e) =>
                                    beginLocalDrag(
                                      e,
                                      {
                                        kind: "slot-char",
                                        groupId: group.id,
                                        nodeId: item.edgeFrom,
                                        label: item.label,
                                        replaceTarget: item.replaceTarget,
                                      },
                                      item.label,
                                      item.replaceTarget ||
                                        "拖动调整顺序或跨组",
                                      accent,
                                      ()=>editById(item.edgeFrom),
                                    )
                                  }
                                >
                                  <GraphInputSwitch
                                    edge={item.edge}
                                    label={"角色 " + item.label}
                                    blocked={
                                      item.node.disabled
                                        ? "来源节点已停用"
                                        : group.node.mutedSlots?.includes(
                                              "character",
                                            )
                                          ? "角色栏已关闭"
                                          : undefined
                                    }
                                  />
                                  <span
                                    className="puzzle-chip-idx"
                                    style={{ background: accent }}
                                  >
                                    <StageCardArt key={stageCardArt(thumb, item.character?.thumb)}
                                      assetId={thumb} portrait={item.character?.thumb} className="stage-actor" />
                                    <b>{index + 1}</b>
                                  </span>
                                  <button
                                    onPointerDown={e => {
                                      e.stopPropagation();
                                      beginLocalDrag(e, {kind:"slot-char", groupId:group.id, nodeId:item.edgeFrom,
                                        label:item.label,replaceTarget:item.replaceTarget},
                                        item.label, "拖到个人库保存副本", accent, () => editById(item.edgeFrom));
                                    }}
                                    onClick={e => { if (!e.detail) editById(item.edgeFrom); }}
                                    title="单击编辑原卡 · 拖动复用"
                                    aria-label={"编辑角色卡 "+item.label}
                                    type="button"
                                    className="puzzle-chip-name"
                                  >
                                    <span className="puzzle-chip-text">{displayName(item.label)}</span>
                                  </button>
                                  {activeBoard.asset && (
                                    <button
                                      className="actor-pin"
                                      disabled={item.disabled}
                                      aria-pressed={pin === item.edgeFrom}
                                      title="点我，再点主图中要替换的人"
                                      aria-label={"在主图定位 " + item.label}
                                      onClick={() =>
                                        setPin(
                                          pin === item.edgeFrom
                                            ? ""
                                            : item.edgeFrom,
                                        )
                                      }
                                    >
                                      ◎
                                    </button>
                                  )}
                                  {isEditing ? (
                                    <input
                                      className="puzzle-target-input"
                                      aria-label="替换原图里的谁"
                                      value={editingTargetText}
                                      placeholder="如：左侧黑夹克"
                                      autoFocus
                                      onChange={(e) =>
                                        setEditingTargetText(
                                          e.currentTarget.value,
                                        )
                                      }
                                      onBlur={() => {
                                        setPuzzleEdgeTarget(
                                          group.id,
                                          item.edgeFrom,
                                          editingTargetText,
                                        );
                                        setEditingTargetKey(null);
                                      }}
                                      onKeyDown={(e) => {
                                        if (e.key === "Enter") {
                                          setPuzzleEdgeTarget(
                                            group.id,
                                            item.edgeFrom,
                                            editingTargetText,
                                          );
                                          setEditingTargetKey(null);
                                        }
                                        if (e.key === "Escape")
                                          setEditingTargetKey(null);
                                      }}
                                    />
                                  ) : (
                                    <button
                                      type="button"
                                      className="puzzle-zone-pill"
                                      title="单击切换站位（左/中/右），双击自定义描述（如：左侧黑夹克）"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        const curIdx =
                                          PUZZLE_ZONE_CYCLE.indexOf(
                                            item.replaceTarget as (typeof PUZZLE_ZONE_CYCLE)[number],
                                          );
                                        const nextZone =
                                          PUZZLE_ZONE_CYCLE[
                                            (curIdx + 1) %
                                              PUZZLE_ZONE_CYCLE.length
                                          ];
                                        setPuzzleEdgeTarget(
                                          group.id,
                                          item.edgeFrom,
                                          nextZone,
                                        );
                                      }}
                                      onDoubleClick={(e) => {
                                        e.stopPropagation();
                                        setEditingTargetKey(editKey);
                                        setEditingTargetText(
                                          item.replaceTarget,
                                        );
                                      }}
                                    >
                                      {item.replaceTarget || "不限位"}
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    className="puzzle-chip-rm"
                                    aria-label={`移出角色 ${item.label}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      detachSourceFromPuzzleGroup(
                                        group.id,
                                        item.edgeFrom,
                                        false,
                                      );
                                    }}
                                  >
                                    <X size={11} />
                                  </button>
                                </motion.div>
                              </div>
                            );
                          })}
                          {insertHint?.groupId === group.id &&
                            insertHint.slot === "chars" &&
                            insertHint.index >= group.characters.length && (
                              <span className="puzzle-insert-pill">
                                松手嵌入
                              </span>
                            )}

                        </div>

                        {addingCharGroupId === group.id && (
                          <div className="puzzle-char-lookup-pop">
                            <CharacterLookup
                              onChoose={(character) => {
                                attachCharacterToPuzzleGroup(
                                  group.id,
                                  character,
                                );
                                setAddingCharGroupId(null);
                                triggerPulse(group.id);
                              }}
                            />
                          </div>
                        )}
                      </div>
                      <StageLanes
                        group={group}
                        hot={hotDropKey}
                        choose={choose}
                        edit={id=>editById(id)}
                        cardMenu={laneMenu}
                        dragCard={(e, nodeId, slot, label) => beginLocalDrag(e,
                          {kind:"graph-node", nodeId, label, category:"reference", lane:slots[slot]},
                          label, "拖到个人库保存副本", undefined, () => editById(nodeId))}
                      />
                      <div className="stage-notes">
                        <label>
                          本次要求
                          <textarea
                            aria-label="本次要求"
                            rows={2}
                            maxLength={10000}
                            value={group.node.taskNote ?? ""}
                            placeholder="仅此图、此方案，例如两人在整理衣领"
                            onChange={(e) => {
                              const taskNote = e.target.value;
                              updatePromptGraph((g) => ({
                                ...g,
                                nodes: g.nodes.map((n) =>
                                  n.id === group.id ? { ...n, taskNote } : n,
                                ),
                              }));
                            }}
                          />
                        </label>
                      </div>
                      <footer
                        className="puzzle-track-foot"
                        data-folded={folded === group.id}
                      >
                        <div className="output-heading">
                          <div className="puzzle-output-preview">
                            <strong className="studio-output-title">
                              最终提示词
                            </strong>
                            <Stepper rows={records.filter(r=>sameGroup(r,activeBoard,group))}
                              text={group.node.manual??group.text}
                              point={points[JSON.stringify([boardKey(activeBoard),group.id])]}
                              fill={r=>recall(activeBoard,group,r)}/>
                            {failure ? (
                              <span
                                className="puzzle-error-inline"
                                role="alert"
                              >
                                {failure.message}
                                <button
                                  type="button"
                                  className="puzzle-link-btn"
                                  onClick={() => onViewFailure(group.id)}
                                >
                                  查看模型原文
                                </button>
                              </span>
                            ) : run?.state === "failed" ? (
                              <span
                                className="puzzle-error-inline"
                                role="alert"
                              >
                                {run.error}
                              </span>
                            ) : group.text ? (
                              <span>
                                <strong className="puzzle-ok-tag">
                                  {group.node.manual ? "手动锁定" : "已出词"}
                                  {!group.node.manual && group.node.result?.tokenInfo && <small style={{fontWeight:400}}> · {group.node.result.tokenInfo}</small>}
                                </strong>
                                {!group.node.manual && group.status === "ready" &&
                                  !!group.node.result?.warnings?.length && (
                                  <small
                                    className="muted"
                                    role="status"
                                    title={group.node.result.warnings.join("\n")}
                                    aria-label={group.node.result.warnings.join("；")}
                                  >
                                    · {group.node.result.warnings.length} 项提醒
                                  </small>
                                )}
                              </span>
                            ) : (
                              <span className="muted">
                                {group.problem ??
                                  (group.status === "stale"
                                    ? "方案已更改，请重新生成提示词"
                                    : "就绪，点「生成提示词」即可运行")}
                              </span>
                            )}
                          </div>
                          <div className="stage-output-tools">
                            {group.node.manual && (
                              <button
                                className="graph-button"
                                onClick={() => {protect(activeBoard,group);editResult(group.id, "")}}
                              >
                                恢复自动结果
                              </button>
                            )}
                            <button
                              className="graph-button"
                              aria-expanded={expandedResult === group.id}
                              onClick={() =>
                                setExpandedResult(
                                  expandedResult === group.id ? "" : group.id,
                                )
                              }
                            >
                              {expandedResult === group.id
                                ? "收起全文"
                                : "展开全文"}
                            </button>
                          </div>
                        </div>
                        {!group.node.manual && group.status === "ready" &&
                          !!group.node.result?.wd14?.length && folded !== group.id && (
                            <TagSourceEvidence key={group.id} sources={group.node.result.wd14} tokenInfo={group.node.result.tokenInfo} compact/>
                          )}
                        <textarea
                          hidden={folded === group.id}
                          aria-label="编辑结果"
                          className="studio-output"
                          rows={4}
                          data-format={localOnly ? "tags" : graphSkillFormatOf(
                            resolveGraphPromptOptions(group.node.promptOptions)
                              .skill,
                          )}
                          data-expanded={expandedResult === group.id}
                          placeholder="最终提示词 · 可直接输入，编辑后手动锁定"
                          value={group.node.manual ?? group.text}
                          onBlur={e=>{if(e.currentTarget.dataset.edited){
                            delete e.currentTarget.dataset.edited;
                            if(group.node.manual)protect(activeBoard,group)
                          }}}
                          onChange={(e) => {
                            e.currentTarget.dataset.edited="1";
                            if(!group.node.manual) protect(activeBoard,group);
                            editResult(group.id, e.target.value)
                          }}
                        />
                      </footer>
                      {generator === group.id && (
                        <StageGenerator
                          key={JSON.stringify([project.id,group.id])}
                          assetId={activeBoard.asset?.id}
                          id={group.id}
                          prompt={group.node.manual ?? group.text}
                          close={() => setGenerator("")}
                          advanced={() => openGenerateForGroup(group)}
                          busy={!!submitting || !!runs.items[group.id]?.job}
                          submitted={(job,snapshot,preview) =>
                            runs.update(group.id, {
                              job, snapshot,preview,selected:undefined,
                              message: "已提交",
                              failed: false,
                            })
                          }
                        />
                      )}{" "}
                    </motion.article>
                  );
                })}
              </AnimatePresence>
            </section>
            {activeGroup && actionBar(activeGroup)}
            </div>
          </div>
        </LayoutGroup>
      )}

      {/* Bottom Live Reuse Dock: Direct Workflow Nodes · Auto History · Batch Switch · Starred/Packs */}
      <section
        className={"puzzle-dock" + (quickBarOpen ? " is-open" : "")}
        aria-label="工作流节点复用与批量底栏"
      >
        {quickBarOpen && (
          <DrawerGrip
            axis="y"
            size={dockHeight}
            min={MIN_DOCK_HEIGHT}
            max={580}
            reset={DEFAULT_DOCK_HEIGHT}
            commit={(next) =>
              next ? updateDockHeight(next) : toggleQuickBar()
            }
          />
        )}
        <div className="puzzle-dock-head">
          <button
            type="button"
            className="puzzle-quickbar-toggle"
            onClick={toggleQuickBar}
            aria-expanded={quickBarOpen}
            title={quickBarOpen ? "收起底部素材库" : "展开底部素材库"}
          >
            {quickBarOpen ? (
              <ChevronDown size={12} />
            ) : (
              <ChevronRight size={12} />
            )}
            <span>素材库</span>
          </button>
          {quickBarOpen && (
            <button
              className="graph-button"
              title="切换小、中、大三档高度"
              onClick={cycleDockHeight}
            >
              高度 {dockHeight < 180 ? 1 : dockHeight < 280 ? 2 : 3} ↕
            </button>
          )}

          <button
            className="graph-button graph-primary"
            onClick={() =>
              setEditor({
                ...newMaterial(),
                ...(dockTab === "personal" ? { assets: [] } : {}),
                categories: filter === "全部" ? [] : [filter],
              })
            }
          >
            <Plus size={13} />
            新建卡片
          </button>
          <div
            className="puzzle-dock-tabs"
            role="tablist"
            aria-label="底栏视图"
          >
            <button
              role="tab"
              aria-selected={dockTab === "personal"}
              title="拖入项目卡片、槽位卡片或整组，保存可跨项目使用的副本"
              data-puzzle-drop="personal"
              data-collecting={hotDropKey === "personal:::"}
              className={dockTab === "personal" ? "active" : ""}
              onClick={() => {
                setDockTab("personal");
                setFilter("全部");
                if (!quickBarOpen) toggleQuickBar();
              }}
            >
              个人库 {personal.length}
            </button>
            {samples.length > 0 && (
              <button
                role="tab"
                aria-selected={dockTab === "samples"}
                className={dockTab === "samples" ? "active" : ""}
                onClick={() => {
                  setDockTab("samples");
                  if (!quickBarOpen) toggleQuickBar();
                }}
              >
                分类素材 {samples.length}
              </button>
            )}
            <button
              type="button"
              role="tab"
              aria-selected={dockTab === "nodes"}
              className={dockTab === "nodes" ? "active" : ""}
              onClick={() => {
                setDockTab("nodes");
                if (!quickBarOpen) toggleQuickBar();
              }}
              title="直接读取当前工作流全部节点作为可复用卡片，无需手动保存"
            >
              <Layers size={12} />
              <span>项目卡片</span>
              <small>{cards.length}</small>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={dockTab === "history"}
              className={dockTab === "history" ? "active" : ""}
              onClick={() => {
                setDockTab("history");
                if (!quickBarOpen) toggleQuickBar();
              }}
              title="自动记录近期实际用过的角色、节点、参考图与组合"
            >
              <History size={12} />
              <span>最近使用</span>
              {historyItems.length > 0 && <small>{historyItems.length}</small>}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={dockTab === "batch"}
              className={dockTab === "batch" ? "active" : ""}
              onClick={() => {
                setDockTab("batch");
                if (!quickBarOpen) toggleQuickBar();
              }}
              title="一键全图批量替换角色/参考节点，或将配置批量同步到所有方案组与主图"
            >
              <ArrowLeftRight size={12} />
              <span>批量快换</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={dockTab === "starred"}
              className={dockTab === "starred" ? "active" : ""}
              onClick={() => {
                setDockTab("starred");
                if (!quickBarOpen) toggleQuickBar();
              }}
              title="已保存的人物组合包与星标常用角色"
            >
              <Star size={12} />
              <span>星标与组合</span>
              {starredCount > 0 && <small>{starredCount}</small>}
            </button>
          </div>

          {quickBarOpen && dockTab === "history" && historyItems.length > 0 && (
            <div className="puzzle-dock-tools">
              <button
                type="button"
                className="puzzle-dock-clear"
                onClick={clearHistory}
              >
                <Trash2 size={11} /> 清空历史
              </button>
            </div>
          )}
        </div>

        <AnimatePresence initial={false}>
          {quickBarOpen && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{
                duration: reducedMotion ? 0 : 0.18,
                ease: "easeOut",
              }}
              className="puzzle-dock-body"
              data-puzzle-drop={dockTab === "personal" ? "personal" : undefined}
              data-collecting={dockTab === "personal" && hotDropKey === "personal:::"}
              data-single={dockHeight < 180}
              style={{ height: "var(--drawer-preview, " + dockHeight + "px)" }}
            >
              {dockTab === "samples" && (
                <IllustrationShelf
                  cards={samples}
                  stage={(c) => useAsBase(c)}
                  swap={activeBoard ? (c) => useAsBase(c, activeBoard.imageNode.id) : undefined}
                  drag={beginLocalDrag}
                  apply={(c) =>
                    applyCards([c], false, {
                      group: activeGroup?.id,
                      slot: cardSlot(c),
                    })
                  }
                  save={async (c) => {
                    const { assets, live, usage, ...material } = c;
                    if (!await window.desktop.importPersonalMaterial(material))
                      throw Error("个人库已有相同卡片");
                    reloadPersonal();
                  }}
                />
              )}
              {(dockTab === "nodes" || dockTab === "personal") && (
                <StageLibrary
                  key={dockTab}
                  personalView={dockTab === "personal"}
                  collect={dockTab === "personal" ? undefined : collectPersonal}
                  cards={dockTab === "personal" ? personal : cards}
                  favoritePersonal={async (card) => {
                    const original = personalRows.find(
                      (row) => row.id === card.id,
                    );
                    if (!original) return;
                    const { live, assets, usage, ...stored } = original;
                    await window.desktop.savePersonalMaterial({
                      ...stored,
                      starred: !card.starred,
                      updated: Date.now(),
                    });
                    reloadPersonal();
                  }}
                  edit={(c) =>
                    setEditor(
                      dockTab === "personal" && !c.name
                        ? { ...c, assets: [] }
                        : c,
                    )
                  }
                  context={context}
                  canRemove={canDeleteCard}
                  remove={deleteCards}
                  apply={applyCards}
                  stage={(c) => useAsBase(c)}
                  replace={
                    activeBoard
                      ? (c) => useAsBase(c, activeBoard.imageNode.id)
                      : undefined
                  }
                  drag={beginLocalDrag}
                  filter={filter}
                  changeFilter={setFilter}
                  slot={catalogSlot}
                  setSlot={setCatalogSlot}
                  whole={totalBoardGroups > 1}
                  scope={
                    batchScope === "active"
                      ? "当前组"
                      : batchScope === "board"
                        ? "本图全部 " + totalBoardGroups
                        : "全部方案 " + totalStageGroups
                  }
                  cycle={cycleBatchScope}
                  extract={extract}
                  setExtract={setExtract}
                />
              )}
              {dockTab === "history" && (
                <div
                  className="puzzle-dock-wrap"
                  data-testid="puzzle-dock-history"
                >
                  {historyItems.map((entry) => (
                    <button
                      key={entry.id}
                      type="button"
                      className="puzzle-quick-chip puzzle-history-chip"
                      onContextMenu={(e) => {
                        const d = entry.payload;
                        const card = allCards.find((c) =>
                          d.kind === "material"
                            ? d.id === c.id
                            : d.kind === "graph-node" && d.nodeId === c.id,
                        );
                        if (card) context(e, card);
                        else if (d.kind === "character" || d.kind === "character-group") context(e, presetCard(d));
                      }}
                      title={`${entry.label}${entry.sublabel ? ` · ${entry.sublabel}` : ""}\n${entry.payload.kind === "material" || entry.payload.kind === "graph-node" ? "单击设置，拖动到目标栏目" : "单击添加，或拖动到目标栏目"}`}
                      onPointerDown={(e) =>
                        beginLocalDrag(
                          e,
                          entry.payload,
                          entry.label,
                          entry.sublabel,
                          entry.accent,
                          (rect) => {
                            const data = entry.payload;
                            const card = allCards.find((c) =>
                              data.kind === "material"
                                ? c.id === data.id
                                : data.kind === "graph-node"
                                  ? data.nodeId === c.id
                                  : false,
                            );
                            if (card) {
                              setEditor(card);
                              return;
                            }
                            flyCardToSelector(
                              {
                                left: rect.left,
                                top: rect.top,
                                width: rect.width,
                                height: rect.height,
                              },
                              entry.payload.kind === "character" ||
                                entry.payload.kind === "character-group" ||
                                (entry.payload.kind === "graph-node" &&
                                  entry.payload.category === "character")
                                ? "#puzzle-char-slot"
                                : "#puzzle-ref-slot",
                              entry.label,
                              entry.accent,
                            );
                            void applyPayload(data, { intent: "attach" });
                          },
                          entry.thumb,
                        )
                      }
                    >
                      {entry.thumb ? (
                        <img
                          className="puzzle-chip-thumb"
                          src={entry.thumb}
                          alt=""
                          draggable={false}
                        />
                      ) : (
                        <i
                          style={{
                            background: entry.accent ?? "var(--accent)",
                          }}
                        />
                      )}
                      <span>{displayName(entry.label)}</span>
                      {entry.sublabel && <small>{entry.sublabel}</small>}
                    </button>
                  ))}
                  {historyItems.length === 0 && (
                    <span className="puzzle-quickbar-hint">
                      你拖入或点击用过的角色、画布节点、参考图与预设会自动记在这里，无需手动收藏
                    </span>
                  )}
                </div>
              )}

              {dockTab === "batch" && (
                <div
                  className="puzzle-batch-strip"
                  data-testid="puzzle-dock-batch"
                >
                  <div className="puzzle-batch-group">
                    <span className="puzzle-batch-label">全图批量换源</span>
                    <select
                      aria-label="要被替换的画布节点"
                      value={effectiveSwapFrom}
                      disabled={!usedSourceNodes.length}
                      onChange={(e) => setSwapFromId(e.target.value)}
                    >
                      {usedSourceNodes.length === 0 ? (
                        <option value="">暂无已接入的来源节点</option>
                      ) : (
                        usedSourceNodes.map((n) => (
                          <option key={n.nodeId} value={n.nodeId}>
                            {displayName(n.label)}（{n.roleLabel} ·{" "}
                            {n.usageCount}组）
                          </option>
                        ))
                      )}
                    </select>
                    <span className="puzzle-batch-arrow">→ 换成</span>
                    <select
                      aria-label="替换为目标画布节点"
                      value={effectiveSwapTo}
                      disabled={!swapCandidates.length}
                      onChange={(e) => setSwapToId(e.target.value)}
                    >
                      {swapCandidates.length === 0 ? (
                        <option value="">画布暂无其他可替换节点</option>
                      ) : (
                        swapCandidates.map((n) => (
                          <option key={n.nodeId} value={n.nodeId}>
                            {displayName(n.label)}（{n.roleLabel}）
                          </option>
                        ))
                      )}
                    </select>
                    <button
                      type="button"
                      className="graph-button graph-primary"
                      disabled={!effectiveSwapFrom || !effectiveSwapTo}
                      onClick={runBatchSwap}
                    >
                      <ArrowLeftRight size={12} /> 立即批量替换
                    </button>
                  </div>

                  <div className="puzzle-batch-divider" />

                  <div className="puzzle-batch-group">
                    <button
                      type="button"
                      className="graph-button"
                      disabled={
                        !activeBoard || !activeGroup || totalBoardGroups < 2
                      }
                      title="把当前方案组的参考图、提取卡和额外修改一键同步给这张图的其余所有并行组"
                      onClick={() => {
                        if (!activeBoard || !activeGroup) return;
                        const count = batchSyncGroupSetupToBoard(
                          activeGroup.id,
                          activeBoard.imageNode.id,
                          "refs-and-instruction",
                        );
                        if (count > 0) {
                          useStore
                            .getState()
                            .notify(
                              `已将参考与修改同步到本图其余 ${count} 个并行组 · Ctrl+Z 可撤销`,
                            );
                        }
                      }}
                    >
                      参考同步本图全组
                    </button>
                    <button
                      type="button"
                      className="graph-button"
                      disabled={!activeGroup || boards.length < 2}
                      title="把当前整套方案组（人物+站位+参考+修改）一键批量复制到顶部所有其他主图上"
                      onClick={() => {
                        if (!activeGroup) return;
                        const count = batchCloneGroupToAllBoards(
                          activeGroup.id,
                        );
                        if (count > 0) {
                          useStore
                            .getState()
                            .notify(
                              `已将当前方案批量套用到其余 ${count} 张主图 · Ctrl+Z 可撤销`,
                            );
                        }
                      }}
                    >
                      本组套用到全部主图 ({Math.max(0, boards.length - 1)})
                    </button>
                  </div>
                </div>
              )}

              {dockTab === "starred" && (
                <div
                  className="puzzle-dock-wrap"
                  data-testid="puzzle-dock-starred"
                >
                  {savedCards.map((c) => (
                    <div className="puzzle-quick-chip" key={c.id}>
                      <button
                        className="star-card"
                        onContextMenu={e => context(e, c)}
                        onPointerDown={(e) =>
                          beginLocalDrag(
                            e,
                            payloadFor(c),
                            c.name,
                            c.note,
                            undefined,
                            () => setEditor(c),
                            c.assetId
                              ? "tkasset://image/" + c.assetId
                              : undefined,
                          )
                        }
                      >
                        {c.assetId && (
                          <img
                            draggable={false}
                            className="puzzle-chip-thumb"
                            src={"tkasset://image/" + c.assetId}
                            alt=""
                          />
                        )}
                        {displayName(c.name)}
                      </button>
                      <button
                        aria-label={"添加 " + c.name}
                        onClick={() => applyCards([c])}
                      >
                        <Plus size={14} />
                      </button>
                    </div>
                  ))}
                  {charGroups.map((group) => {
                    const accent = characterAccent(
                      group.members[0]?.character.id ?? group.id,
                    );
                    return (
                      <button
                        key={group.id}
                        type="button"
                        className="puzzle-quick-chip puzzle-quick-group"
                        onContextMenu={e => context(e,presetCard({kind:"character-group",group}))}
                        title={`整组嵌入：${group.members.map((m) => m.character.name).join(" + ")}\n拖动落位或单击直接飞入当前组`}
                        onPointerDown={(e) =>
                          beginLocalDrag(
                            e,
                            { kind: "character-group", group },
                            group.name,
                            `${group.members.length} 人组合`,
                            accent,
                            (rect) => {
                              flyCardToSelector(
                                {
                                  left: rect.left,
                                  top: rect.top,
                                  width: rect.width,
                                  height: rect.height,
                                },
                                "#puzzle-char-slot",
                                group.name,
                                accent,
                              );
                              void applyPayload(
                                { kind: "character-group", group },
                                { intent: "attach" },
                              );
                            },
                          )
                        }
                      >
                        <Users size={11} />
                        <span>{group.name}</span>
                        <small>{group.members.length}</small>
                      </button>
                    );
                  })}
                  {pinned.map((character) => {
                    const accent = characterAccent(character.id);
                    return (
                      <button
                        key={character.id}
                        onContextMenu={e => context(e,presetCard({kind:"character",character}))}
                        type="button"
                        className="puzzle-quick-chip"
                        title={`${character.name} · ${seriesLabel(character.series,true) || character.id}\n拖到主图左/中/右，或单击直接飞入当前组`}
                        onPointerDown={(e) =>
                          beginLocalDrag(
                            e,
                            { kind: "character", character },
                            character.name,
                            seriesLabel(character.series),
                            accent,
                            (rect) => {
                              flyCardToSelector(
                                {
                                  left: rect.left,
                                  top: rect.top,
                                  width: rect.width,
                                  height: rect.height,
                                },
                                "#puzzle-char-slot",
                                character.name,
                                accent,
                              );
                              void applyPayload(
                                { kind: "character", character },
                                { intent: "attach" },
                              );
                            },
                          )
                        }
                      >
                        <i style={{ background: accent }} />
                        <span>{characterLabel(character)}</span>
                      </button>
                    );
                  })}
                  {starredCount === 0 && (
                    <span className="puzzle-quickbar-hint">
                      暂无星标或人物组合 ·
                      日常直接用「项目卡片」与「最近使用」即可免保存复用
                    </span>
                  )}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </section>

      {/* Floating Velocity-Tilted Drag Ghost Portal */}
      {drag && <DragGhostPortal drag={drag} />}
    </div>
  );
}

function DragGhostPortal({ drag }: { drag: ActivePuzzleDrag }) {
  return createPortal(
    <div
      className="puzzle-drag-ghost"
      style={{
        transform: `translate3d(${drag.x - drag.width * 0.45}px, ${drag.y - drag.height * 0.45}px, 0) scale(1.04) rotate(${drag.tilt.toFixed(1)}deg)`,
        width: drag.width,
      }}
    >
      {drag.thumb && (
        <img className="puzzle-ghost-thumb" src={drag.thumb} alt="" />
      )}
      {!drag.thumb && drag.accent && (
        <span
          className="puzzle-ghost-bar"
          style={{ background: drag.accent }}
        />
      )}
      <div className="puzzle-ghost-text">
        <strong>{drag.label}</strong>
        {drag.sublabel && <small>{drag.sublabel}</small>}
      </div>
      {drag.altKey && <span className="puzzle-ghost-copy">+ 复制</span>}
    </div>,
    document.querySelector(".app") ?? document.body,
  );
}
