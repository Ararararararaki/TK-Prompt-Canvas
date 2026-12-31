import { useEffect, useState, useMemo } from "react";
import { Group, Rect, Text } from "react-konva";
import {
  commandsFromMaterialCard,
  commandsFromLayoutToPuzzle,
  commandsFromPuzzleGroupToLayout,
} from "../../shared/scene/fusion";
import {
  cardSlot,
  nodeCards,
  projectPuzzleWorkspace,
  slots,
  type Card,
} from "../../shared/agent/projection";
import {
  commandsFromLayoutRecipe,
  LAYOUT_RECIPES,
} from "../../shared/scene/layout-recipes";
import {
  layoutDraftToCommands,
  type LayoutDraft,
} from "../../shared/layout-draft";
import { revision } from "../../shared/scene/commands";
import { worldMatrix, decompose } from "../../shared/scene/geometry";
import { useStore } from "../core/store";
import { useWorkbenchMode, usePuzzleBus } from "../core/workbench-drop";
import { isWorkflowView } from "../core/workbench-view";
import { attachCards } from "../core/stage-materials";
import { visibleSceneBox } from "../core/scene-placement";
import { navigate } from "../core/actions";

export function sendLayout(boardId: string, groupId: string) {
  const s = useStore.getState();
  try {
    const r = commandsFromPuzzleGroupToLayout(s.project, boardId, groupId);
    if (!s.batch(r.commands)) return;
    s.workspace({ editorView: "layout" });
    s.select(r.createdIds);
    requestAnimationFrame(() => navigate("fit"));
    s.notify(r.summary, { undo: true });
  } catch (e) {
    s.notify(String(e));
  }
}
export function SendPuzzle() {
  return (
    <button
      onClick={() => {
        const s = useStore.getState();
        try {
          const { commands, summary, boardId, groupId } =
            commandsFromLayoutToPuzzle(s.project, s.selection);
          if (!s.batch(commands)) return;
          useWorkbenchMode.getState().setWorkflowMode("puzzle");
          s.workspace({ editorView: "workflow" });
          requestAnimationFrame(() =>
            window.dispatchEvent(
              new CustomEvent("agent:focus", { detail: { boardId, groupId } }),
            ),
          );
          s.notify(summary, { undo: true });
        } catch (e) {
          s.notify(String(e));
        }
      }}
    >
      送去拼图工作台
    </button>
  );
}
export function placeCard(card: Card, at?: { x: number; y: number }) {
  const s = useStore.getState();
  try {
    if (isWorkflowView(s.project)) {
      const id = usePuzzleBus.getState().activeGroupId;
      if (!id) return s.notify("请先选择拼图方案");
      return attachCards([card], [id]);
    }
    const b = visibleSceneBox(s.project);
    const r = commandsFromMaterialCard(
      s.project,
      card,
      at ?? { x: b.x + b.width / 2, y: b.y + b.height / 2 },
    );
    if (s.batch(r.commands)) {
      s.select(r.createdIds);
      s.notify(r.summary, { undo: true });
    }
  } catch (e) {
    s.notify(String(e));
  }
}
export function Cards({ query }: { query: string }) {
  const p = useStore((s) => s.project),
    [personal, set] = useState<Card[]>([]),
    [error, fail] = useState(false),
    [filter, pick] = useState(
      () => localStorage.getItem("tk-card-filter") || "全部",
    );
  useEffect(() => {
    let live = true;
    fail(false);
    set([]);
    window.desktop.personalMaterials().then(
      (rows) => {
        if (live) set(rows.map(({ card, assets }) => ({ ...card, assets })));
      },
      () => {
        if (live) fail(true);
      },
    );
    return () => {
      live = false;
    };
  }, [p.id]);
  return (
    <div style={{ height: "100%", overflow: "auto", padding: 6 }}>
      <select
        aria-label="卡片筛选"
        value={filter}
        onChange={(e) => {
          pick(e.target.value);
          localStorage.setItem("tk-card-filter", e.target.value);
        }}
      >
        {[
          "全部",
          "人物",
          "服装",
          "动作",
          "表情",
          "背景",
          "光影",
          "构图",
          "文字",
          "其他",
          "个人库",
          "项目节点",
        ].map((k) => (
          <option key={k}>{k}</option>
        ))}
      </select>
      {error && <small>个人库加载失败</small>}
      {[...nodeCards(p), ...p.materials, ...personal].map((c: Card, i) => {
        const source = c.live
          ? "项目节点"
          : personal.includes(c)
            ? "个人库"
            : "项目卡";
        const kind =
          cardSlot(c) === "character" || c.categories.includes("人物")
            ? "人物"
            : cardSlot(c) === "free" &&
                !c.assetId &&
                !c.recipe &&
                !c.categories.includes("其他")
              ? "文字"
              : slots[cardSlot(c)];
        if (
          !["全部", source, kind, ...c.categories].includes(filter) ||
          ![c.name, c.note, c.text, kind, ...c.categories]
            .join(" ")
            .toLowerCase()
            .includes(query.trim().toLowerCase())
        )
          return null;
        return (
          <button
            key={i}
            style={{
              display: "block",
              width: "100%",
              textAlign: "left",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              padding: 7,
            }}
            title={c.note + " " + c.text}
            draggable
            onDragStart={(e) =>
              e.dataTransfer.setData(
                "application/x-tk-material",
                JSON.stringify(c),
              )
            }
            onClick={() => placeCard(c)}
          >
            {c.assetId && (
              <img
                loading="lazy"
                width={32}
                height={32}
                style={{
                  objectFit: "cover",
                  verticalAlign: "middle",
                  marginRight: 6,
                }}
                draggable={false}
                src={"tkasset://image/" + c.assetId}
              />
            )}
            <small>
              {source} · {kind}
            </small>{" "}
            {c.name}
          </button>
        );
      })}
    </div>
  );
}
type Preview = { draft: LayoutDraft; targetNodeId?: string; version: string };
export function useLayoutTools() {
  const p = useStore((s) => s.project),
    [preview, set] = useState<Preview>(),
    [open, toggle] = useState(false),
    [busy, wait] = useState(false),
    [brief, write] = useState("");
  const version = revision(p);
  useEffect(() => {
    if (preview && preview.version !== version) {
      set(undefined);
      useStore.getState().notify("场景已修改，旧方案已取消");
    }
  }, [preview, version]);
  async function generate(targetNodeId?: string) {
    if (busy || preview?.version === version) return;
    wait(true);
    try {
      const result = targetNodeId
        ? await window.desktop.aiDecomposeRegions(p, targetNodeId)
        : await window.desktop.aiDraftLayout(p, brief);
      if (revision(useStore.getState().project) !== version)
        throw Error("场景已修改，请重新生成");
      set({ draft: result.draft, targetNodeId, version });
      toggle(false);
    } catch (e) {
      const message = (e instanceof Error ? e.message : String(e)).replace(
        /^Error invoking remote method '[^']+': (?:Error: )?/,
        "",
      );
      useStore.getState().notify(message.split("\n")[0].slice(0, 120));
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    const split = (e: Event) => void generate((e as CustomEvent).detail);
    window.addEventListener("layout:split", split);
    return () => window.removeEventListener("layout:split", split);
  });
  const s = useStore.getState(),
    g = useMemo(
      () =>
        !p.nodes.length
          ? projectPuzzleWorkspace(p).boards.flatMap((b) => b.groups)[0]
          : undefined,
      [p.nodes, p.promptGraph, p.assets],
    );
  const active = preview?.version === version ? preview : undefined;
  const plan = useMemo(
    () => active && layoutDraftToCommands(p, active.draft, active),
    [active, version],
  );
  const owner = p.nodes.find((n) => n.id === active?.targetNodeId);
  const boxes = active && (
    <Group
      {...(owner ? decompose(worldMatrix(p, owner)) : {})}
      listening={false}
    >
      {active.draft.items.map(({ bbox: [x, y, r, b], label, name }, i) => {
        const sx = owner ? owner.width / active.draft.width : 1,
          sy = owner ? owner.height / active.draft.height : 1;
        const color = {
          text: "#bb6229",
          character: "#098779",
          object: "#506cca",
        }[label];
        return (
          <Group key={i} x={x * sx} y={y * sy}>
            <Rect
              width={(r - x) * sx}
              height={(b - y) * sy}
              stroke={color}
              dash={[8, 5]}
              strokeWidth={2}
            />
            <Text
              fill={color}
              text={
                "方案 · " +
                (
                  name ||
                  { text: "文字", character: "人物", object: "物体" }[label]
                ).slice(0, 10)
              }
              fontSize={16}
            />
          </Group>
        );
      })}
    </Group>
  );
  const bar = (
    <div className="layout-bar">
      {busy ? (
        "正在生成方案…"
      ) : plan ? (
        <>
          <span title={plan.problems.join(" / ")}>
            预览 {plan.draft.items.length} 个区域 · {plan.draft.width}×
            {plan.draft.height} {plan.problems[0]}
          </span>
          <button
            onClick={() => {
              if (
                revision(useStore.getState().project) === version &&
                s.batch(plan.commands, "agent")
              ) {
                set(undefined);
                navigate("fit");
                s.notify("已应用 AI 版面方案", { undo: true });
              }
            }}
          >
            应用方案
          </button>
          <button onClick={() => set(undefined)}>取消</button>
        </>
      ) : open ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void generate();
          }}
        >
          <input
            autoFocus
            aria-label="一句话描述场景"
            placeholder="一句话描述场景"
            value={brief}
            maxLength={4000}
            onChange={(e) => write(e.target.value)}
          />
          <button
            title="使用当前 AI 连接，结合本地核实的角色标签生成草案"
            disabled={!brief.trim()}
          >
            生成预览
          </button>
          <button type="button" onClick={() => toggle(false)}>
            取消
          </button>
        </form>
      ) : (
        !p.nodes.length && (
          <>
            {LAYOUT_RECIPES.map((r) => (
              <button
                key={r.id}
                onClick={() => {
                  if (s.batch(commandsFromLayoutRecipe(p, r.id))) {
                    navigate("fit");
                    s.notify("已应用" + r.name, { undo: true });
                  }
                }}
              >
                {r.name}
              </button>
            ))}
            <button
              disabled={!g}
              onClick={() => g && sendLayout(g.imageNodeId, g.id)}
            >
              从拼图方案导入
            </button>
          </>
        )
      )}
    </div>
  );
  return {
    bar,
    boxes,
    button: (
      <button
        style={{ width: "auto" }}
        disabled={busy || !!active}
        onClick={() => toggle(true)}
      >
        AI 铺版面
      </button>
    ),
  };
}
