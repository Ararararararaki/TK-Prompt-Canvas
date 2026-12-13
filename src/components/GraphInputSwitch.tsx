import { Eye, EyeOff } from "lucide-react";
import { soloState, type GraphEdge } from "../../shared/prompt-graph";
import { useStore } from "../core/store";
import { setGraphInputMuted, toggleGraphSolo } from "../core/prompt-graph";

export default function GraphInputSwitch({
  edge,
  label,
  blocked,
}: {
  edge: GraphEdge;
  label: string;
  blocked?: string;
}) {
  const state = useStore((s) => soloState(s.project.promptGraph, edge));
  const muted = state ? state === "other" : !!edge.muted;
  const action =
    state === "solo"
      ? "退出独显"
      : state
        ? "切换独显"
        : muted
          ? "恢复"
          : "隐藏";
  const hint =
    state === "solo"
      ? "正在独显，点击恢复同栏原状态"
      : state
        ? "点击切换独显，再点恢复同栏原状态"
        : (muted ? "恢复这张卡" : "仅在当前方案隐藏这张卡") +
          " · Alt + 单击只启用同栏这张卡，再点恢复";
  return (
    <button
      type="button"
      className="graph-input-switch"
      aria-label={action + " " + label}
      aria-pressed={!muted}
      data-solo={state === "solo"}
      title={blocked ? hint + "。当前" + blocked : hint}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        if (e.altKey || state) toggleGraphSolo(edge.from, edge.to);
        else setGraphInputMuted(edge.from, edge.to, !edge.muted);
      }}
    >
      {muted ? <EyeOff size={15} /> : <Eye size={15} />}
    </button>
  );
}
