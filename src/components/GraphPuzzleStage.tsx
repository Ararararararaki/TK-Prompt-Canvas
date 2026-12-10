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
  GitBranch,
  GripVertical,
  History,
  ImagePlus,
  Layers,
  LoaderCircle,
  Play,
  Plus,
  Search,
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
import {
  graphRoles,
  type GraphRole,
} from "../../shared/prompt-graph";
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
  attachExistingNodeToPuzzleGroup,
  attachReferenceImageToPuzzleGroup,
  attachTextToPuzzleGroup,
  batchApplyNodeToGroups,
  batchCloneGroupToAllBoards,
  batchSwapSourceAcrossGraph,
  batchSyncGroupSetupToBoard,
  clonePuzzleGroupToImage,
  collectReusableGraphNodes,
  detachSourceFromPuzzleGroup,
  ensureGroupGenerationNode,
  ensurePuzzleImageBoard,
  moveOrCopyCharacterBetweenGroups,
  projectPuzzleWorkspace,
  PUZZLE_REF_ROLES,
  PUZZLE_ZONE_CYCLE,
  removePuzzleGroup,
  removePuzzleBoard,
  setPuzzleEdgeTarget,
  setPuzzleReferenceRole,
  swapPuzzleBoardImage,
  type PuzzleBoard,
  type PuzzleGroup,
  type PuzzleReusableNode,
  type ReusableNodeCategory,
} from "../core/graph-puzzle";
import {
  commitGraphInstruction,
  updatePromptGraph,
  usePromptGraphRun,
} from "../core/prompt-graph";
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
  useWorkbenchMode,
  type ActivePuzzleDrag,
  type ResourcePayload,
} from "../core/workbench-drop";
import CharacterLookup from "./CharacterLookup";
import { roleLabels } from "./graph-roles";
import "./graph-puzzle.css";

const REF_ROLE_SHORT: Partial<Record<GraphRole, string>> = {
  clothes: "服装参考",
  expression: "表情参考",
  light: "光线参考",
  background: "背景参考",
  composition: "构图参考",
  free: "综合参考",
};

const QUICK_BAR_KEY = "tk-puzzle-quickbar-v1";
const DOCK_HEIGHT_KEY = "tk-puzzle-dock-height-v1";
const MIN_DOCK_HEIGHT = 68;
const DEFAULT_DOCK_HEIGHT = 158;

function readQuickBarOpen() {
  try {
    return localStorage.getItem(QUICK_BAR_KEY) !== "0";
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
    if (Number.isFinite(raw) && raw >= MIN_DOCK_HEIGHT)
      return clampDockHeight(raw);
  } catch {}
  return DEFAULT_DOCK_HEIGHT;
}

const EMPTY_PINNED: NonNullable<ReturnType<typeof useAi.getState>["config"]>["pinnedCharacters"] = [];
const EMPTY_GROUPS: NonNullable<ReturnType<typeof useAi.getState>["config"]>["graphCharacterGroups"] = [];

export default function GraphPuzzleStage({
  selected,
  onSelectNode,
  onOpenDetails,
  onRunCard,
  onPreviewAsset,
  onViewFailure,
}: {
  selected: string | null;
  onSelectNode: (id: string | null) => void;
  onOpenDetails: (id: string) => void;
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
  const setWorkflowMode = useWorkbenchMode((s) => s.setWorkflowMode);
  const drag = usePuzzleBus((s) => s.drag);
  const pendingAction = usePuzzleBus((s) => s.pendingAction);
  const historyItems = usePuzzleHistory((s) => s.items);
  const recordHistory = usePuzzleHistory((s) => s.record);
  const clearHistory = usePuzzleHistory((s) => s.clear);
  const stagePrefs = usePuzzleStagePreferences();

  const reducedMotion = project.workspace.motion === "off";
  const springTransition = reducedMotion ? { duration: 0.01 } : PUZZLE_SPRING;
  const accordionTransition = reducedMotion
    ? { duration: 0.01 }
    : ACCORDION_SPRING;

  const projection = useMemo(
    () => projectPuzzleWorkspace(project),
    [project],
  );
  const { boards } = projection;
  const reusableNodes = useMemo(
    () => collectReusableGraphNodes(project),
    [project],
  );

  const [activeBoardId, setActiveBoardId] = useState<string>(
    () => boards[0]?.imageNode.id ?? "",
  );
  const [activeGroupByBoard, setActiveGroupByBoard] = useState<
    Record<string, string>
  >({});
  const [quickBarOpen, setQuickBarOpen] = useState(readQuickBarOpen);
  const [dockHeight, setDockHeight] = useState(readDockHeight);
  const [resizingDock, setResizingDock] = useState(false);
  const [dockTab, setDockTab] = useState<"nodes" | "history" | "batch" | "starred">(
    () => (reusableNodes.length > 0 ? "nodes" : historyItems.length > 0 ? "history" : "nodes"),
  );
  const [dockCategory, setDockCategory] = useState<"all" | ReusableNodeCategory>("all");
  const [dockSearch, setDockSearch] = useState("");
  const [batchScope, setBatchScope] = useState<"active" | "board" | "all">("active");
  const [swapFromId, setSwapFromId] = useState("");
  const [swapToId, setSwapToId] = useState("");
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
    void useAi.getState().loadConfig().catch(() => {});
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
  }, [activeBoard?.imageNode.id, activeGroup?.id]);

  // 队列显示范围：0 = 全部；否则只显示最近 N 张，当前主图始终保留。
  const visibleBoards = useMemo(() => {
    const range = stagePrefs.filmstripRange;
    if (!range || boards.length <= range) return boards;
    const tail = boards.slice(-range);
    const activeId = activeBoard?.imageNode.id;
    if (activeId && !tail.some((b) => b.imageNode.id === activeId)) {
      const current = boards.find((b) => b.imageNode.id === activeId);
      if (current) return [current, ...tail];
    }
    return tail;
  }, [boards, stagePrefs.filmstripRange, activeBoard]);
  const hiddenBoardCount = boards.length - visibleBoards.length;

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
    if (activeBoard?.imageNode.id === board.imageNode.id)
      setActiveBoardId("");
    usePuzzleBus.getState().setActive(null, null);
    useStore
      .getState()
      .notify(
        `已移除主图「${label}」及其 ${board.groups.length} 个方案组（Ctrl+Z 可撤销）`,
      );
  }

  function focusBoard(boardId: string, groupId?: string) {
    setActiveBoardId(boardId);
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
      return await window.desktop.galleryImport(key);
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
    const targetBoard =
      boards.find((b) => b.imageNode.id === options.boardId) ?? activeBoard;
    let targetGroupId =
      options.groupId ??
      (targetBoard
        ? activeGroupByBoard[targetBoard.imageNode.id] ??
          targetBoard.groups[0]?.id
        : undefined) ??
      activeGroup?.id;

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
        "replacement",
        "方案 A · 换人物",
      );
      if (created) {
        targetGroupId = created;
        focusGroup(targetBoard.imageNode.id, created);
      }
    }

    if (payload.kind === "graph-node") {
      const targetGroupIds =
        !options.dropZone && batchScope === "all"
          ? boards.flatMap((b) => b.groups.map((g) => g.id))
          : !options.dropZone && batchScope === "board" && activeBoard
            ? activeBoard.groups.map((g) => g.id)
            : targetGroupId
              ? [targetGroupId]
              : [];

      if (
        payload.category === "image" &&
        (options.dropZone === "img-swap" ||
          options.dropZone === "filmstrip-new" ||
          options.intent === "stage")
      ) {
        const asset = payload.assetId
          ? project.assets.find((a) => a.id === payload.assetId)
          : undefined;
        if (asset) {
          if (options.dropZone === "img-swap" && targetBoard) {
            if (swapPuzzleBoardImage(targetBoard.imageNode.id, asset)) {
              recordHistory({
                id: `node:${payload.nodeId}`,
                label: payload.label,
                sublabel: "画布图",
                thumb: `tkasset://image/${asset.id}`,
                payload,
              });
              useStore
                .getState()
                .notify(`已换底图为「${asset.name}」，原有人物阵容已保留`);
              if (targetGroupId) triggerPulse(targetGroupId);
            }
            return;
          }
          const ensured = ensurePuzzleImageBoard(asset, "replacement");
          if (ensured) {
            if (ensured.inherited) notifyInheritedBoard();
            focusBoard(ensured.imageNodeId, ensured.groupId);
            triggerPulse(ensured.groupId);
            recordHistory({
              id: `node:${payload.nodeId}`,
              label: payload.label,
              sublabel: "画布图",
              thumb: `tkasset://image/${asset.id}`,
              payload,
            });
          }
        }
        return;
      }

      if (!targetGroupIds.length) {
        useStore.getState().notify("请先选一张主图或将图片送上舞台");
        return;
      }

      const asIdentity =
        options.dropZone === "chars" || options.dropZone === "img-zone"
          ? true
          : options.dropZone === "refs"
            ? false
            : undefined;

      if (targetGroupIds.length > 1) {
        const count = batchApplyNodeToGroups(targetGroupIds, payload.nodeId, {
          asIdentity,
          replaceTarget: options.zoneLabel,
        });
        if (count > 0) {
          if (targetGroupId) triggerPulse(targetGroupId);
          recordHistory({
            id: `node:${payload.nodeId}`,
            label: payload.label,
            sublabel: payload.category === "character" ? "画布人物" : "画布节点",
            accent: characterAccent(payload.nodeId),
            thumb: payload.assetId ? `tkasset://image/${payload.assetId}` : undefined,
            payload,
          });
          useStore
            .getState()
            .notify(
              `已将「${payload.label}」批量接入 ${count} 个方案组 · Ctrl+Z 可撤销`,
            );
        } else {
          useStore.getState().notify("目标方案组已接入该节点或存在环路");
        }
        return;
      }

      const singleId = targetGroupIds[0];
      if (
        attachExistingNodeToPuzzleGroup(singleId, payload.nodeId, {
          asIdentity,
          replaceTarget: options.zoneLabel,
          insertIndex: options.insertIndex,
        })
      ) {
        if (targetBoard) focusGroup(targetBoard.imageNode.id, singleId);
        triggerPulse(singleId);
        recordHistory({
          id: `node:${payload.nodeId}`,
          label: payload.label,
          sublabel: payload.category === "character" ? "画布人物" : "画布节点",
          accent: characterAccent(payload.nodeId),
          thumb: payload.assetId ? `tkasset://image/${payload.assetId}` : undefined,
          payload,
        });
        useStore.getState().notify(`已复用工作流节点「${payload.label}」`);
      } else {
        useStore.getState().notify("无法接入该节点（不能接入自身或产生循环）");
      }
      return;
    }

    if (payload.kind === "asset" || payload.kind === "gallery") {
      const asset =
        payload.kind === "asset"
          ? payload.asset
          : await resolveGalleryAsset(payload.item.key);
      if (!asset) return;

      if (options.dropZone === "img-swap" && targetBoard) {
        if (swapPuzzleBoardImage(targetBoard.imageNode.id, asset)) {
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

      if (
        options.dropZone === "refs" ||
        options.dropZone === "open-group" ||
        options.dropZone === "collapsed-group" ||
        options.intent === "reference"
      ) {
        if (!targetGroupId) {
          useStore.getState().notify("请先选一张主图或将图片送上舞台");
          return;
        }
        if (attachReferenceImageToPuzzleGroup(targetGroupId, asset, "clothes")) {
          triggerPulse(targetGroupId);
          recordHistory({
            id: `asset:${asset.id}`,
            label: asset.name,
            sublabel: "参考图",
            thumb: `tkasset://image/${asset.id}`,
            payload: { kind: "asset", asset },
          });
          useStore
            .getState()
            .notify(`已将「${asset.name}」设为服装参考小卡（点标签可切换用途）`);
        }
        return;
      }

      const ensured = ensurePuzzleImageBoard(asset, "replacement");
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
          sublabel: payload.character.series || "角色",
          accent: characterAccent(payload.character.id),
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
            accent: characterAccent(payload.group.members[0]?.character.id ?? payload.group.id),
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
        attachCharacterGroupToPuzzleGroup(targetGroupId, payload.group.members, {
          forcedTarget: options.zoneLabel,
          insertIndex: options.insertIndex,
        })
      ) {
        if (targetBoard) focusGroup(targetBoard.imageNode.id, targetGroupId);
        triggerPulse(targetGroupId);
        recordHistory({
          id: `pack:${payload.group.id}`,
          label: payload.group.name,
          sublabel: `${payload.group.members.length} 人组合`,
          accent: characterAccent(payload.group.members[0]?.character.id ?? payload.group.id),
          payload,
        });
        useStore
          .getState()
          .notify(`已整组嵌入「${payload.group.name}」`);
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
        useStore
          .getState()
          .notify(`已追加额外修改「${payload.preset.name}」`);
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
        useStore
          .getState()
          .notify(`已套用节点预设「${payload.preset.name}」`);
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
      if (payload.kind === "character" || payload.kind === "slot-char")
        return ["chars", "img-zone", "collapsed-group", "open-group"].includes(
          zoneType,
        );
      if (payload.kind === "graph-node") {
        if (payload.category === "character")
          return ["chars", "img-zone", "collapsed-group", "open-group"].includes(
            zoneType,
          );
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
      const items = [...zone.querySelectorAll<HTMLElement>("[data-puzzle-item]")];
      for (let i = 0; i < items.length; i++) {
        const r = items[i].getBoundingClientRect();
        if (x < r.left + r.width * 0.5 && y < r.bottom + 14) return i;
      }
      return items.length;
    }

    const onMove = (ev: PointerEvent) => {
      const current = usePuzzleBus.getState().drag;
      if (!current) return;
      const hit = document.elementFromPoint(ev.clientX, ev.clientY);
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
      if (!current) return;

      const hit = document.elementFromPoint(ev.clientX, ev.clientY);
      const zone = hit?.closest<HTMLElement>("[data-puzzle-drop]");
      const zt = zone?.dataset.puzzleDrop ?? "";

      if (zone && acceptsZone(current.payload, zt)) {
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
      } else if (current.payload.kind === "slot-char" && !ev.altKey) {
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
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if (!moved && onClickInstead) onClickInstead(rect);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

  async function saveCurrentGroupAsPack(group: PuzzleGroup) {
    const members = group.characters
      .filter((c) => !!c.character)
      .map((c) => ({
        character: c.character!,
        replaceTarget: c.replaceTarget || undefined,
      }));
    if (!members.length) {
      setSavePackErr("当前组还没有角色卡，无法保存组合");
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
        .notify("已保存人物组合包，可在底栏速抽条或左侧「人物 / 预设」中随时整组复用");
    } catch (cause) {
      setSavePackErr(presetSaveError(cause));
    } finally {
      setSavePackBusy(false);
    }
  }

  async function copyPrompt(group: PuzzleGroup) {
    const text = group.text.trim();
    if (!text) return;
    // 走主进程剪贴板通道：渲染层 navigator.clipboard 在未获得焦点 / 无权限时会静默失败
    try {
      await window.desktop.copyText(text);
    } catch (cause) {
      useStore.getState().notify("复制失败：" + (cause instanceof Error ? cause.message : String(cause)));
      return;
    }
    setCopiedId(group.id);
    window.setTimeout(() => setCopiedId((cur) => (cur === group.id ? null : cur)), 1500);
    useStore.getState().notify("已复制提示词");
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
    const next = dockHeight < 140 ? 200 : dockHeight < 280 ? 340 : 112;
    updateDockHeight(next);
  }

  function startDockResize(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    const startY = event.clientY;
    const startHeight = dockHeight;
    let latest = startHeight;
    setResizingDock(true);
    document.body.style.cursor = "ns-resize";

    const onMove = (ev: PointerEvent) => {
      latest = clampDockHeight(startHeight + (startY - ev.clientY));
      setDockHeight(latest);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      setResizingDock(false);
      document.body.style.cursor = "";
      try {
        localStorage.setItem(DOCK_HEIGHT_KEY, String(latest));
      } catch {}
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

  const dragPayload = drag?.payload;
  const dragKind = dragPayload?.kind ?? "";
  const isImageDrag =
    dragKind === "asset" ||
    dragKind === "gallery" ||
    (dragPayload?.kind === "graph-node" && dragPayload.category === "image");
  const isCharDrag =
    dragKind === "character" ||
    dragKind === "character-group" ||
    dragKind === "slot-char" ||
    (dragPayload?.kind === "graph-node" &&
      dragPayload.category === "character");

  const filteredReusableNodes = useMemo(() => {
    const q = dockSearch.trim().toLowerCase();
    return reusableNodes.filter((item) => {
      if (dockCategory !== "all" && item.category !== dockCategory) return false;
      if (!q) return true;
      return (
        item.label.toLowerCase().includes(q) ||
        item.roleLabel.toLowerCase().includes(q) ||
        item.sublabel.toLowerCase().includes(q) ||
        item.textPreview.toLowerCase().includes(q)
      );
    });
  }, [reusableNodes, dockCategory, dockSearch]);

  const usedSourceNodes = useMemo(
    () => reusableNodes.filter((n) => n.usageCount > 0),
    [reusableNodes],
  );
  const effectiveSwapFrom = useMemo(() => {
    if (usedSourceNodes.some((n) => n.nodeId === swapFromId)) return swapFromId;
    return usedSourceNodes[0]?.nodeId ?? "";
  }, [usedSourceNodes, swapFromId]);
  const swapCandidates = useMemo(
    () => reusableNodes.filter((n) => n.nodeId !== effectiveSwapFrom),
    [reusableNodes, effectiveSwapFrom],
  );
  const effectiveSwapTo = useMemo(() => {
    if (swapCandidates.some((n) => n.nodeId === swapToId)) return swapToId;
    return swapCandidates[0]?.nodeId ?? "";
  }, [swapCandidates, swapToId]);

  const totalBoardGroups = activeBoard?.groups.length ?? 0;
  const totalStageGroups = boards.reduce((sum, b) => sum + b.groups.length, 0);
  const starredCount = charGroups.length + pinned.length;

  function cycleBatchScope() {
    setBatchScope((cur) =>
      cur === "active" ? "board" : cur === "board" ? "all" : "active",
    );
  }

  function runBatchSwap() {
    if (!effectiveSwapFrom || !effectiveSwapTo) return;
    const targetNode = reusableNodes.find((n) => n.nodeId === effectiveSwapTo);
    const count = batchSwapSourceAcrossGraph(effectiveSwapFrom, effectiveSwapTo);
    if (count > 0) {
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
      {/* Top Bar: Mode Switcher + Multi-Image Filmstrip */}
      <div className="puzzle-topbar">
        <div
          className="workflow-mode-switch"
          role="group"
          aria-label="工作流视图模式"
        >
          <button
            type="button"
            className="active"
            aria-pressed="true"
            onClick={() => setWorkflowMode("puzzle")}
          >
            <Sparkles size={13} /> 拼图舞台
          </button>
          <button
            type="button"
            aria-pressed="false"
            onClick={() => setWorkflowMode("nodes")}
          >
            <GitBranch size={13} /> 节点连线
          </button>
        </div>

        <div
          className={
            "puzzle-filmstrip" +
            (stagePrefs.filmstripCollapsed ? " is-collapsed" : "") +
            (stagePrefs.filmstripDensity === "compact" ? " is-compact" : "")
          }
          aria-label="舞台图片队列"
        >
          <button
            type="button"
            className="puzzle-film-toggle"
            aria-expanded={!stagePrefs.filmstripCollapsed}
            aria-label={
              stagePrefs.filmstripCollapsed ? "展开主图队列" : "收起主图队列"
            }
            title={
              stagePrefs.filmstripCollapsed
                ? "展开主图队列"
                : "收起主图队列，把顶部空间让给画布"
            }
            onClick={() =>
              stagePrefs.update({
                filmstripCollapsed: !stagePrefs.filmstripCollapsed,
              })
            }
          >
            {stagePrefs.filmstripCollapsed ? (
              <ChevronRight size={12} />
            ) : (
              <ChevronDown size={12} />
            )}
          </button>

          {stagePrefs.filmstripCollapsed ? (
            <span
              className="puzzle-film-collapsed"
              title="主图队列已收起；点左侧箭头展开"
            >
              <Layers size={12} />
              {boards.length ? `${boards.length} 张主图` : "队列为空"}
              {activeBoard?.asset ? ` · 当前「${activeBoard.asset.name}」` : ""}
            </span>
          ) : (
            <>
              {hiddenBoardCount > 0 && (
                <button
                  type="button"
                  className="puzzle-film-more"
                  title={`队列里还有 ${hiddenBoardCount} 张更早的主图；把显示范围改成「全部」即可看到，主图本身没有被删除`}
                  onClick={() =>
                    stagePrefs.update({ filmstripRange: 0 })
                  }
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
                      data-puzzle-drop="filmstrip-board"
                      data-board-id={board.imageNode.id}
                      className={
                        "puzzle-film-item" + (isActive ? " active" : "")
                      }
                      title={`${board.asset?.name ?? board.imageNode.label} · ${board.groups.length} 组并行\n把任意方案组的「⠿」拖到这里可跨图复用整套阵容`}
                      onClick={() =>
                        focusBoard(
                          board.imageNode.id,
                          activeGroupByBoard[board.imageNode.id] ??
                            board.groups[0]?.id,
                        )
                      }
                    >
                      <span className="puzzle-film-thumb">
                        {board.asset ? (
                          <img
                            src={`tkasset://image/${board.asset.id}`}
                            alt=""
                            draggable={false}
                          />
                        ) : (
                          <ImagePlus size={14} />
                        )}
                      </span>
                      <span className="puzzle-film-meta">
                        <strong>
                          {board.asset?.name ?? board.imageNode.label}
                        </strong>
                        <small>{board.groups.length} 组并行</small>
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
            </>
          )}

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

          {!stagePrefs.filmstripCollapsed && (
            <>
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
            </>
          )}
        </div>

        {importingGallery && (
          <span className="puzzle-busy-pill" role="status">
            <LoaderCircle size={12} className="spin" /> 载入画廊原图…
          </span>
        )}
      </div>

      {/* Center Stage */}
      {!activeBoard ? (
        <div className="puzzle-empty" data-puzzle-drop="filmstrip-new">
          <div className="puzzle-empty-card">
            <Sparkles size={26} />
            <h3>把左侧图片送上舞台，开始像拼图一样搭提示词</h3>
            <p>
              从左侧<strong>「素材」</strong>或<strong>「画廊」</strong>点击「上台」或直接拖一张图过来，再把角色卡、人物组合包、服装参考图和额外修改一块块嵌进去——所有更改与「节点连线」实时互通，可随时一键切换。
            </p>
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
                onClick={() => setWorkflowMode("nodes")}
              >
                <GitBranch size={14} /> 切到节点连线
              </button>
            </div>
          </div>
        </div>
      ) : (
        <LayoutGroup id={`puzzle-board-${activeBoard.imageNode.id}`}>
          <div className="puzzle-main-grid">
            {/* Left Column: Hero Image Stage */}
            <section className="puzzle-hero-col" aria-label="主图舞台">
              <div
                id="puzzle-hero-stage"
                className="puzzle-hero-frame"
                onDoubleClick={() =>
                  activeBoard.asset && onPreviewAsset(activeBoard.asset)
                }
              >
                {activeBoard.asset ? (
                  <img
                    src={`tkasset://image/${activeBoard.asset.id}`}
                    alt={activeBoard.asset.name}
                    draggable={false}
                  />
                ) : (
                  <div className="puzzle-hero-missing">
                    <ImagePlus size={24} />
                    <span>素材未载入</span>
                  </div>
                )}

                {/* Bottom live character zone badges */}
                {activeGroup && activeGroup.characters.length > 0 && (
                  <div className="puzzle-hero-badges" aria-hidden="true">
                    {(["左侧", "居中", "右侧"] as const).map((zone) => {
                      const items = activeGroup.characters.filter(
                        (c) => c.replaceTarget === zone,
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
                              {c.label}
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
                      (hotDropKey ===
                      `img-swap:${activeBoard.imageNode.id}::`
                        ? " is-hot"
                        : "")
                    }
                  >
                    <strong>
                      松手替换主图（保留全部 {activeBoard.groups.length} 组人物）
                    </strong>
                    <span>若想当服装/风格参考，请拖到右侧「附加参考槽」</span>
                  </div>
                </div>

                {activeBoard.asset && (
                  <button
                    type="button"
                    className="puzzle-hero-zoom"
                    aria-label="放大查看主图"
                    title="放大查看原图"
                    onClick={() => onPreviewAsset(activeBoard.asset!)}
                  >
                    <Expand size={13} />
                  </button>
                )}
              </div>

              <div className="puzzle-hero-foot">
                <div className="puzzle-hero-info">
                  <strong title={activeBoard.asset?.name ?? activeBoard.imageNode.label}>
                    {activeBoard.asset?.name ?? activeBoard.imageNode.label}
                  </strong>
                  <small>
                    {activeBoard.asset
                      ? `${activeBoard.asset.width} × ${activeBoard.asset.height}`
                      : "未关联图片"}{" "}
                    · 拖左侧图可一键换底
                  </small>
                </div>
                <div className="puzzle-hero-btns">
                  {activeBoard.asset && (
                    <button
                      type="button"
                      className="graph-button"
                      title={
                        isLibraryAsset(activeBoard.asset)
                          ? "在左侧项目素材中定位"
                          : "将此主图存入项目素材"
                      }
                      onClick={() => {
                        if (!activeBoard.asset) return;
                        if (isLibraryAsset(activeBoard.asset))
                          locateAssetInLibrary(activeBoard.asset.id);
                        else saveAssetsToLibrary([activeBoard.asset.id]);
                      }}
                    >
                      <Archive size={12} />
                      {isLibraryAsset(activeBoard.asset) ? "已存" : "存素材"}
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
                    title="为这张主图再挂一组独立的人物方案（也可直接把人物组合包拖到此按钮上）"
                    onClick={() => {
                      const created = addPuzzleParallelGroup(
                        activeBoard.imageNode.id,
                        "replacement",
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
            <section
              className="puzzle-groups-col"
              aria-label="作用在此图的并行人物组"
            >
              {activeBoard.groups.length === 0 && (
                <div className="puzzle-no-groups">
                  <p>这张主图还没有挂人物处理组</p>
                  <button
                    type="button"
                    className="graph-button graph-primary"
                    onClick={() => {
                      const created = addPuzzleParallelGroup(
                        activeBoard.imageNode.id,
                        "replacement",
                        "方案 A · 换人物",
                      );
                      if (created) focusGroup(activeBoard.imageNode.id, created);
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
                  const failure = group.node.lastFailure;
                  const collapseDropKey = `collapsed-group:${activeBoard.imageNode.id}:${group.id}:`;
                  const charsDropKey = `chars:${activeBoard.imageNode.id}:${group.id}:`;
                  const refsDropKey = `refs:${activeBoard.imageNode.id}:${group.id}:`;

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
                          title="按住拖到顶部另一张图片上，跨图复用整组人物！"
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
                          {group.node.label}
                        </strong>
                        <div className="puzzle-track-chips">
                          {group.characters.length ? (
                            group.characters.map((c) => (
                              <span
                                key={c.edgeFrom}
                                className="puzzle-mini-chip"
                              >
                                <i
                                  style={{
                                    background: characterAccent(
                                      c.character?.id ?? c.edgeFrom,
                                    ),
                                  }}
                                />
                                {c.label}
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
                          title="按住拖到顶部另一张图片上，跨图复用整组人物与参考！"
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
                                ...graphRoles.filter((r) => r !== "replacement"),
                              ] as GraphRole[]
                            ).map((r) => (
                              <option key={r} value={r}>
                                {roleLabels[r]}
                              </option>
                            ))}
                          </select>
                        )}
                        <input
                          className="puzzle-group-name-input"
                          aria-label="方案组名称"
                          value={group.node.label}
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
                        <div className="puzzle-head-actions">
                          <button
                            type="button"
                            className="graph-button"
                            disabled={!group.characters.some((c) => c.character)}
                            title="将当前角色阵容存为可复用人物组合包"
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
                            type="button"
                            className="graph-button"
                            title="打开高级侧栏：WD14 / Skill / 模型 / 输出尺寸 / 节点预设"
                            onClick={() => onOpenDetails(group.id)}
                          >
                            <Settings2 size={12} /> 设置
                          </button>
                          <button
                            type="button"
                            className="graph-button graph-primary"
                            disabled={isRunning || !!group.problem}
                            title={group.problem ?? "运行本组提示词"}
                            onClick={() =>
                              onRunCard(group.id, group.status === "ready")
                            }
                          >
                            {isRunning ? (
                              <LoaderCircle size={12} className="spin" />
                            ) : (
                              <Play size={12} />
                            )}
                            {isRunning ? "生成中…" : "生成提示词"}
                          </button>
                          <button
                            type="button"
                            className="icon-button"
                            aria-label={`移除方案组 ${group.node.label}`}
                            title="移除此并行方案组（保留原图，Ctrl+Z 可撤销）"
                            onClick={() => removePuzzleGroup(group.id)}
                          >
                            <X size={13} />
                          </button>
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
                        <div className="puzzle-slot-chips">
                          {group.characters.length === 0 && (
                            <span className="puzzle-slot-placeholder">
                              把左侧「人物」或底部「★ 速抽条」里的角色卡 / 人物组拖到这里（或拖到主图左/中/右）…
                            </span>
                          )}
                          {group.characters.map((item, index) => {
                            const accent = characterAccent(
                              item.character?.id ?? item.edgeFrom,
                            );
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
                                  title={`${item.label}${item.character?.id ? `\n${item.character.id}` : ""}\n拖动排序或跨组迁移（按住 Alt 复制），拖出空白处断开`}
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
                                      item.replaceTarget || "拖动调整顺序或跨组",
                                      accent,
                                    )
                                  }
                                >
                                  <span
                                    className="puzzle-chip-idx"
                                    style={{ background: accent }}
                                  >
                                    {index + 1}
                                  </span>
                                  <span className="puzzle-chip-name">
                                    {item.label}
                                  </span>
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
                                        const curIdx = PUZZLE_ZONE_CYCLE.indexOf(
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
                                        setEditingTargetText(item.replaceTarget);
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
                          <button
                            type="button"
                            className="puzzle-inline-add-char"
                            title="直接搜索添加角色"
                            onClick={() =>
                              setAddingCharGroupId(
                                addingCharGroupId === group.id ? null : group.id,
                              )
                            }
                          >
                            <Plus size={12} /> 搜角色
                          </button>
                        </div>

                        {addingCharGroupId === group.id && (
                          <div className="puzzle-char-lookup-pop">
                            <CharacterLookup
                              onChoose={(character) => {
                                attachCharacterToPuzzleGroup(group.id, character);
                                setAddingCharGroupId(null);
                                triggerPulse(group.id);
                              }}
                            />
                          </div>
                        )}
                      </div>

                      {/* Mixed Reference Images + Modifiers + Inline Extra Instruction */}
                      <div
                        id="puzzle-ref-slot"
                        data-puzzle-drop="refs"
                        data-board-id={activeBoard.imageNode.id}
                        data-group-id={group.id}
                        className={
                          "puzzle-slot puzzle-ref-slot" +
                          (hotDropKey === refsDropKey ? " is-hot" : "")
                        }
                      >
                        <div className="puzzle-ref-row">
                          <span className="puzzle-slot-label">附加参考 / 要求</span>
                          {group.references.map((ref) => (
                            <motion.span
                              key={ref.edgeFrom}
                              layout
                              transition={SNAP_SPRING}
                              data-puzzle-item="ref"
                              className="puzzle-ref-chip"
                            >
                              {ref.asset && (
                                <img
                                  className="puzzle-ref-thumb"
                                  src={`tkasset://image/${ref.asset.id}`}
                                  alt=""
                                  draggable={false}
                                />
                              )}
                              {ref.role && (
                                <button
                                  type="button"
                                  className="puzzle-ref-role"
                                  title="点击切换参考用途（服装 / 表情 / 光线 / 背景 / 构图）"
                                  onClick={() => {
                                    const i = PUZZLE_REF_ROLES.indexOf(
                                      ref.role!,
                                    );
                                    const nextRole =
                                      PUZZLE_REF_ROLES[
                                        (i + 1) % PUZZLE_REF_ROLES.length
                                      ];
                                    setPuzzleReferenceRole(
                                      ref.edgeFrom,
                                      nextRole,
                                    );
                                  }}
                                >
                                  {REF_ROLE_SHORT[ref.role] ??
                                    roleLabels[ref.role]}
                                </button>
                              )}
                              <span
                                className="puzzle-ref-name"
                                title={ref.textPreview || ref.label}
                              >
                                {ref.label}
                              </span>
                              <button
                                type="button"
                                className="puzzle-chip-rm"
                                aria-label={`移除参考 ${ref.label}`}
                                onClick={() =>
                                  detachSourceFromPuzzleGroup(
                                    group.id,
                                    ref.edgeFrom,
                                    true,
                                  )
                                }
                              >
                                <X size={11} />
                              </button>
                            </motion.span>
                          ))}
                          {insertHint?.groupId === group.id &&
                            insertHint.slot === "refs" && (
                              <span className="puzzle-insert-pill">
                                松手作为参考嵌入
                              </span>
                            )}
                          {group.references.length === 0 && (
                            <span className="puzzle-slot-placeholder small">
                              可拖左侧图片至此变服装/光影参考小卡，或拖入「额外修改 / 节点预设」
                            </span>
                          )}
                        </div>
                        <input
                          className="puzzle-extra-input"
                          aria-label="拼图组额外修改"
                          placeholder="额外修改 / 本步要求（直接输入即可生效，也可拖左侧预设进来）…"
                          value={group.node.instruction}
                          onChange={(e) =>
                            commitGraphInstruction(
                              group.id,
                              e.currentTarget.value,
                            )
                          }
                        />
                      </div>

                      {/* Output & Generation Bar */}
                      <footer className="puzzle-track-foot">
                        <div className="puzzle-output-preview">
                          {failure ? (
                            <span className="puzzle-error-inline" role="alert">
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
                            <span className="puzzle-error-inline" role="alert">
                              {run.error}
                            </span>
                          ) : group.text ? (
                            <span title={group.text}>
                              <strong className="puzzle-ok-tag">已出词</strong>
                              {group.text}
                            </span>
                          ) : (
                            <span className="muted">
                              {group.problem ?? "就绪，点「生成提示词」即可运行"}
                            </span>
                          )}
                        </div>
                        <div className="puzzle-foot-btns">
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
                          <button
                            type="button"
                            className="graph-button"
                            title="连接或打开该方案组的 ComfyUI 生图面板"
                            onClick={() => openGenerateForGroup(group)}
                          >
                            <Wand2 size={12} /> 去生图
                          </button>
                        </div>
                      </footer>
                    </motion.article>
                  );
                })}
              </AnimatePresence>
            </section>
          </div>
        </LayoutGroup>
      )}

      {/* Bottom Live Reuse Dock: Direct Workflow Nodes · Auto History · Batch Switch · Starred/Packs */}
      <section
        className={"puzzle-dock" + (quickBarOpen ? " is-open" : "")}
        aria-label="工作流节点复用与批量底栏"
      >
        {quickBarOpen && (
          <div
            className={
              "puzzle-dock-resizer" + (resizingDock ? " is-dragging" : "")
            }
            role="separator"
            aria-orientation="horizontal"
            aria-label="调整复用栏高度"
            aria-valuenow={dockHeight}
            aria-valuemin={MIN_DOCK_HEIGHT}
            aria-valuemax={580}
            tabIndex={0}
            title="上下拖动调整复用栏高度 · 双击快速切换展开高度"
            onPointerDown={startDockResize}
            onDoubleClick={cycleDockHeight}
            onKeyDown={(e) => {
              if (e.key === "ArrowUp") {
                e.preventDefault();
                updateDockHeight(dockHeight + 36);
              } else if (e.key === "ArrowDown") {
                e.preventDefault();
                updateDockHeight(dockHeight - 36);
              }
            }}
          >
            <i />
          </div>
        )}
        <div className="puzzle-dock-head">
          <button
            type="button"
            className="puzzle-quickbar-toggle"
            onClick={toggleQuickBar}
            aria-expanded={quickBarOpen}
            title={quickBarOpen ? "收起底部复用栏" : "展开底部复用栏"}
          >
            {quickBarOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            <span>复用栏</span>
          </button>

          <div className="puzzle-dock-tabs" role="tablist" aria-label="底栏视图">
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
              <span>画布节点</span>
              <small>{reusableNodes.length}</small>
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

          {quickBarOpen && dockTab === "nodes" && (
            <div className="puzzle-dock-tools">
              <div className="puzzle-dock-filters" role="group" aria-label="画布节点分类">
                {(
                  [
                    ["all", "全部"],
                    ["character", "人物"],
                    ["reference", "参考·提取"],
                    ["text", "文字"],
                    ["image", "图片"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className={dockCategory === key ? "active" : ""}
                    onClick={() => setDockCategory(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <label className="puzzle-dock-search">
                <Search size={11} />
                <input
                  aria-label="筛选画布节点"
                  placeholder="搜节点名/词…"
                  value={dockSearch}
                  onChange={(e) => setDockSearch(e.target.value)}
                />
              </label>
              <button
                type="button"
                className={
                  "puzzle-scope-pill" +
                  (batchScope !== "active" ? " is-batch" : "")
                }
                onClick={cycleBatchScope}
                title="点击切换单击卡片时的作用范围：当前组 / 本图全部组 / 全舞台全部组"
              >
                {batchScope === "active"
                  ? "作用: 当前组"
                  : batchScope === "board"
                    ? `批量: 本图全组 (${totalBoardGroups})`
                    : `批量: 全部组 (${totalStageGroups})`}
              </button>
            </div>
          )}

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

        {quickBarOpen && (
          <div className="puzzle-dock-body" style={{ height: dockHeight }}>
            {dockTab === "nodes" && (
              <div className="puzzle-dock-nodes-grid" data-testid="puzzle-dock-nodes">
                {filteredReusableNodes.map((item: PuzzleReusableNode) => {
                  const accent = characterAccent(item.nodeId);
                  const isSelf = item.nodeId === activeGroup?.id;
                  const thumb = item.thumbAssetId
                    ? `tkasset://image/${item.thumbAssetId}`
                    : undefined;
                  const payload: ResourcePayload = {
                    kind: "graph-node",
                    nodeId: item.nodeId,
                    category: item.category,
                    label: item.label,
                    assetId: item.thumbAssetId,
                  };
                  return (
                    <div
                      key={item.nodeId}
                      role="button"
                      tabIndex={0}
                      className={
                        "puzzle-node-card" + (isSelf ? " is-self" : "")
                      }
                      aria-label={`画布节点 ${item.label}`}
                      title={`${item.roleLabel} · ${item.label}${item.textPreview ? `\n${item.textPreview.slice(0, 140)}` : ""}\n单击直接复用（当前范围：${batchScope === "active" ? "当前组" : batchScope === "board" ? "本图全组" : "全部组"}），拖动落位到主图或任意槽位`}
                      onPointerDown={(e) => {
                        if (isSelf) return;
                        beginLocalDrag(
                          e,
                          payload,
                          item.label,
                          item.roleLabel,
                          accent,
                          (rect) => {
                            flyCardToSelector(
                              {
                                left: rect.left,
                                top: rect.top,
                                width: rect.width,
                                height: rect.height,
                              },
                              item.category === "character"
                                ? "#puzzle-char-slot"
                                : item.category === "image"
                                  ? "#puzzle-hero-stage"
                                  : "#puzzle-ref-slot",
                              item.label,
                              accent,
                            );
                            void applyPayload(payload, {
                              intent:
                                item.category === "image"
                                  ? activeBoard
                                    ? "reference"
                                    : "stage"
                                  : "attach",
                            });
                          },
                          thumb,
                        );
                      }}
                    >
                      {thumb ? (
                        <img
                          className="puzzle-node-thumb"
                          src={thumb}
                          alt=""
                          draggable={false}
                        />
                      ) : (
                        <span
                          className="puzzle-node-bar"
                          style={{ background: accent }}
                        />
                      )}
                      <div className="puzzle-node-info">
                        <strong>{item.label}</strong>
                        <span className="puzzle-node-meta">
                          <em>{item.roleLabel}</em>
                          {item.textPreview && (
                            <i className="puzzle-node-ready" title="已有提示词结果">
                              ✓
                            </i>
                          )}
                          {item.usageCount > 0 && (
                            <small>{item.usageCount}组</small>
                          )}
                        </span>
                      </div>
                      <div className="puzzle-node-actions" data-dock-action="1">
                        {!isSelf && totalBoardGroups > 1 && (
                          <button
                            type="button"
                            className="puzzle-node-mini-btn"
                            title="一键接入本图全部并行组"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (!activeBoard) return;
                              const count = batchApplyNodeToGroups(
                                activeBoard.groups.map((g) => g.id),
                                item.nodeId,
                              );
                              if (count > 0) {
                                if (activeGroup) triggerPulse(activeGroup.id);
                                useStore
                                  .getState()
                                  .notify(
                                    `已将「${item.label}」批量接入本图 ${count} 个并行组 · Ctrl+Z 可撤销`,
                                  );
                              }
                            }}
                          >
                            全组
                          </button>
                        )}
                        <button
                          type="button"
                          className="puzzle-node-mini-icon"
                          aria-label={`查看节点 ${item.label} 详情`}
                          title="打开该节点的详细设置与提示词"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenDetails(item.nodeId);
                          }}
                        >
                          <Settings2 size={11} />
                        </button>
                      </div>
                    </div>
                  );
                })}
                {filteredReusableNodes.length === 0 && (
                  <span className="puzzle-quickbar-hint">
                    {reusableNodes.length === 0
                      ? "当前画布暂无节点 · 从左侧拖入图片/角色，或在「节点连线」建好卡片后，这里会自动同步为现成可复用素材"
                      : "没有匹配的画布节点"}
                  </span>
                )}
              </div>
            )}

            {dockTab === "history" && (
              <div className="puzzle-dock-wrap" data-testid="puzzle-dock-history">
                {historyItems.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    className="puzzle-quick-chip puzzle-history-chip"
                    title={`${entry.label}${entry.sublabel ? ` · ${entry.sublabel}` : ""}\n单击重新飞入当前组，或拖动到目标槽位`}
                    onPointerDown={(e) =>
                      beginLocalDrag(
                        e,
                        entry.payload,
                        entry.label,
                        entry.sublabel,
                        entry.accent,
                        (rect) => {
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
                          void applyPayload(entry.payload, { intent: "attach" });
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
                    <span>{entry.label}</span>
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
              <div className="puzzle-batch-strip" data-testid="puzzle-dock-batch">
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
                          {n.label}（{n.roleLabel} · {n.usageCount}组）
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
                          {n.label}（{n.roleLabel}）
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
                    disabled={!activeBoard || !activeGroup || totalBoardGroups < 2}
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
                      const count = batchCloneGroupToAllBoards(activeGroup.id);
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
              <div className="puzzle-dock-wrap" data-testid="puzzle-dock-starred">
                {charGroups.map((group) => {
                  const accent = characterAccent(
                    group.members[0]?.character.id ?? group.id,
                  );
                  return (
                    <button
                      key={group.id}
                      type="button"
                      className="puzzle-quick-chip puzzle-quick-group"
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
                      type="button"
                      className="puzzle-quick-chip"
                      title={`${character.name} · ${character.series || character.id}\n拖到主图左/中/右，或单击直接飞入当前组`}
                      onPointerDown={(e) =>
                        beginLocalDrag(
                          e,
                          { kind: "character", character },
                          character.name,
                          character.series,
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
                      <span>{character.name}</span>
                    </button>
                  );
                })}
                {starredCount === 0 && (
                  <span className="puzzle-quickbar-hint">
                    暂无星标或人物组合 · 日常直接用「画布节点」与「最近使用」即可免保存复用
                  </span>
                )}
              </div>
            )}
          </div>
        )}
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
