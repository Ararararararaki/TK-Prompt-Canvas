import { StageCardArt } from "./StageCardArt";

import { displayName } from "./StudioTools";
import { Plus, X, ChevronLeft, ChevronRight } from "lucide-react";
import GraphInputSwitch from "./GraphInputSwitch";
import { type GraphEdge } from "../../shared/prompt-graph";
import {
  type PuzzleGroup,
  detachSourceFromPuzzleGroup,
  setPuzzleReferenceRole,
} from "../core/graph-puzzle";
import { slotKeys, slots, slotOf, type Slot } from "../core/stage-materials";
import { updatePromptGraph } from "../core/prompt-graph";
import { useStore } from "../core/store";
export function patchEdge(id: string, from: string, patch: Partial<GraphEdge>) {
  updatePromptGraph((g) => ({
    ...g,
    edges: g.edges.map((e) =>
      e.from === from && e.to === id ? { ...e, ...patch } : e,
    ),
  }));
}
export function LaneLabel({
  group,
  slot,
  choose,
}: {
  group: PuzzleGroup;
  slot: Slot;
  choose: (s: Slot) => void;
}) {
  const muted = group.node.mutedSlots?.includes(slot);
  const populated =
    slot === "character"
      ? group.characters.length > 0
      : group.references.some((ref) => slotOf(ref.role) === slot);
  if (!populated)
    return (
      <div className="lane-label empty-lane">
        <button
          title={"从素材库选择" + slots[slot]}
          onClick={() => choose(slot)}
        >
          <Plus size={11} />
          {slots[slot]}
        </button>
      </div>
    );
  return (
    <div className="lane-label">
      <input
        type="checkbox"
        aria-label={"启用" + slots[slot]}
        title="关闭后本栏不参与反推，素材保留"
        checked={!muted}
        onChange={() =>
          updatePromptGraph((g) => ({
            ...g,
            nodes: g.nodes.map((n) =>
              n.id === group.id
                ? {
                    ...n,
                    mutedSlots: muted
                      ? group.node.mutedSlots?.filter((r) => r !== slot)
                      : [...(group.node.mutedSlots ?? []), slot],
                  }
                : n,
            ),
          }))
        }
      />
      <button title={"从素材库选择" + slots[slot]} onClick={() => choose(slot)}>
        {slots[slot]}
        <Plus size={11} />
      </button>
    </div>
  );
}
export function StageLanes({
  group,
  choose,
  hot,
  edit,
  dragCard,
  cardMenu,
}: {
  dragCard: (
    e: React.PointerEvent<HTMLElement>,
    id: string,
    slot: Slot,
    label: string,
  ) => void;
  cardMenu: (e: React.MouseEvent, id: string, slot: Slot) => void;
  group: PuzzleGroup;
  choose: (s: Slot) => void;
  hot: string;
  edit: (id: string) => void;
}) {
  return (
    <div className="stage-lanes" id="puzzle-ref-slot">
      {slotKeys
        .filter((s) => s !== "character")
        .map((slot) => {
          const items = group.references.filter((r) => slotOf(r.role) === slot);
          const off = group.node.mutedSlots?.includes(slot);
          return (
            <div
              key={slot}
              data-puzzle-drop="lane"
              data-board-id={group.imageNodeId}
              data-group-id={group.id}
              data-zone-label={slot}
              className={
                "stage-lane" +
                (items.length ? " populated" : "") +
                (off ? " muted-lane" : "") +
                (hot ===
                "lane:" + group.imageNodeId + ":" + group.id + ":" + slot
                  ? " is-hot"
                  : "")
              }
            >
              <LaneLabel group={group} slot={slot} choose={choose} />
              <div className="stage-lane-items">
                {items.map((ref, i) => {
                  const edge = ref.edge;
                  const blocked = ref.node.disabled
                    ? "来源节点已停用"
                    : off
                      ? "栏目已关闭"
                      : edge.forPerson &&
                          !group.characters.some(
                            (c) => c.edgeFrom === edge.forPerson && !c.disabled,
                          )
                        ? "绑定的角色未启用"
                        : undefined;
                  const shift = (delta: number) =>
                    updatePromptGraph((g) => {
                      const edges = g.edges.slice(),
                        a = edges.findIndex(
                          (e) => e.from === ref.edgeFrom && e.to === group.id,
                        ),
                        b = edges.findIndex(
                          (e) =>
                            e.from === items[i + delta]?.edgeFrom &&
                            e.to === group.id,
                        );
                      if (a < 0 || b < 0) return g;
                      [edges[a], edges[b]] = [edges[b], edges[a]];
                      return { ...g, edges };
                    });
                  return (
                    <div
                      className="puzzle-ref-chip stage-ref"
                      data-paused={ref.disabled}
                      key={ref.edgeFrom}
                      onContextMenu={(e) => cardMenu(e, ref.edgeFrom, slot)}
                      onPointerDown={(e)=>dragCard(e,ref.edgeFrom,slot,ref.label)}
                      title={[ref.label, ref.textPreview]
                        .filter(Boolean)
                        .join("\n")}
                    >
                      <GraphInputSwitch
                        edge={edge}
                        label={slots[slot] + " " + ref.label}
                        blocked={blocked}
                      />
                      <button
                        className="stage-ref-open"
                        title="单击编辑原卡 · 拖到个人库保存副本"
                        aria-label={"编辑"+slots[slot]+"卡 "+ref.label}
                        onPointerDown={(e) =>
                          dragCard(e, ref.edgeFrom, slot, ref.label)
                        }
                        onClick={(e) => {
                          if (e.detail === 0) edit(ref.edgeFrom);
                        }}
                      >
                        <StageCardArt
                          assetId={ref.node.coverAssetId ?? ref.asset?.id}
                          portrait={ref.node.kind === "reference" && ref.node.source.kind === "character"
                            ? ref.node.source.character.thumb : undefined}
                        />
                        <span>{displayName(ref.label)}</span>
                      </button>
                      <div className="stage-ref-tools">
                        <select
                          aria-label={"用途 " + ref.label}
                          title={
                            ref.imageNodeId && ref.node.kind === "transform"
                              ? "独立提取，生成时可能调用模型"
                              : "仅将这份内容用于指定栏目"
                          }
                          className="puzzle-ref-role"
                          value={slot}
                          onChange={(e) => {
                            const s = e.target.value as Slot;
                            if (
                              ref.imageNodeId &&
                              ref.imageNodeId !== ref.edgeFrom &&
                              ref.node.kind === "transform"
                            )
                              setPuzzleReferenceRole(ref.edgeFrom, s, group.id);
                            else
                              patchEdge(group.id, ref.edgeFrom, {
                                slot: s,
                                autoDress: undefined,
                                solo: undefined,
                              });
                          }}
                        >
                          {slotKeys
                            .filter((s) => s !== "character")
                            .map((s) => (
                              <option key={s} value={s}>
                                {slots[s]}
                              </option>
                            ))}
                        </select>
                        {(group.characters.length > 0 || edge.forPerson) && (
                          <select
                            aria-label={"应用角色 " + ref.label}
                            value={edge.forPerson ?? ""}
                            onChange={(e) =>
                              patchEdge(group.id, ref.edgeFrom, {
                                forPerson: e.target.value || undefined,
                                autoDress: undefined,
                              })
                            }
                          >
                            <option value="">全图</option>
                            {edge.forPerson &&
                              !group.characters.some(
                                (c) => c.edgeFrom === edge.forPerson,
                              ) && (
                                <option value={edge.forPerson}>
                                  角色已移除 · 暂停
                                </option>
                              )}
                            {group.characters.map((c, i) => (
                              <option value={c.edgeFrom} key={c.edgeFrom}>
                                {i + 1} {c.disabled ? "暂停 · " : ""}
                                {displayName(c.label)}
                              </option>
                            ))}
                          </select>
                        )}
                        {items.length > 1 && (
                          <span>
                            <button aria-label={"前移 " + ref.label} disabled={!i} onClick={() => shift(-1)}>
                              <ChevronLeft size={12} />
                            </button>
                            <button
                              aria-label={"后移 " + ref.label}
                              disabled={i === items.length - 1}
                              onClick={() => shift(1)}
                            >
                              <ChevronRight size={12} />
                            </button>
                          </span>
                        )}
                      </div>
                      <button
                        className="ref-remove"
                        aria-label={"移出 " + ref.label}
                        onClick={() =>
                          detachSourceFromPuzzleGroup(group.id, ref.edgeFrom)
                        }
                      >
                        <X size={12} />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
    </div>
  );
}
export function StagePin({
  group,
  assetId,
  mode,
  done,
}: {
  group: PuzzleGroup;
  assetId: string;
  mode: string;
  done: () => void;
}) {
  const asset = useStore((s) => s.project.assets.find((a) => a.id === assetId));
  if (!asset) return null;
  return (
    <div
      className={"stage-pins" + (mode ? " picking" : "")}
      style={{
        width: "min(100cqw, " + (asset.width * 100) / asset.height + "cqh)",
        height: "min(100cqh, " + (asset.height * 100) / asset.width + "cqw)",
      }}
      onClick={(e) => {
        if (!mode) return;
        const rect = e.currentTarget.getBoundingClientRect(),
          x = (e.clientX - rect.left) / rect.width,
          y = (e.clientY - rect.top) / rect.height;
        patchEdge(group.id, mode, {
          point: [x, y],
          replaceTarget: x < 0.39 ? "左侧" : x > 0.61 ? "右侧" : "居中",
        });
        done();
      }}
    >
      {group.characters.map((c, i) => {
        const point = !c.disabled && c.edge.point;
        return point ? (
          <b
            key={c.edgeFrom}
            style={{ left: 100 * point[0] + "%", top: 100 * point[1] + "%" }}
          >
            {i + 1}
          </b>
        ) : null;
      })}
    </div>
  );
}
