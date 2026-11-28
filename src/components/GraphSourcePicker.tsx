import { useEffect, useId, useMemo, useRef, useState } from "react";
import { matchesGraphSearch } from "../../shared/graph-presets";
import {
  isGenerationNode,
  type PromptGraphNode,
} from "../../shared/prompt-graph";
import { roleLabels } from "./graph-roles";

function describe(node: PromptGraphNode): [string, string[]] {
  switch (node.kind) {
    case "reference": {
      if (node.gallery) return ["画廊", ["图片"]];
      const { source } = node;
      if (source.kind === "character") {
        const { name, trigger, series, id, aliases } = source.character;
        return ["角色", [name, trigger, series, id, ...(aliases ?? [])]];
      }
      return source.kind === "image" ? ["图片", []] : ["文字", [source.text]];
    }
    case "transform":
      return [
        roleLabels[node.role],
        [
          "处理",
          node.role === "replacement" ? "替换" : "提取",
          node.instruction,
          node.manual ?? "",
          node.result?.text ?? "",
        ],
      ];
    case "combine":
      return [
        "组合",
        [node.instruction, node.manual ?? "", node.result?.text ?? ""],
      ];
    case "output":
      return [
        isGenerationNode(node) ? "生图" : "输出",
        [node.manual ?? "", node.result?.text ?? ""],
      ];
  }
}

export default function GraphSourcePicker({
  label,
  placeholder,
  nodes,
  connected,
  unavailable = connected,
  onChoose,
}: {
  label: string;
  placeholder: string;
  nodes: PromptGraphNode[];
  connected: string[];
  unavailable?: string[];
  onChoose: (node: PromptGraphNode) => boolean;
}) {
  const id = useId();
  const options = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(-1);
  const matches = useMemo(
    () =>
      nodes.flatMap((node) => {
        const [type, fields] = describe(node);
        return matchesGraphSearch(query, [node.label, type, ...fields])
          ? [{ node, type }]
          : [];
      }),
    [nodes, query],
  );
  const enabled = matches.flatMap(({ node }, index) =>
    unavailable.includes(node.id) ? [] : [index],
  );
  const activeIndex = enabled.includes(active) ? active : -1;
  useEffect(() => {
    if (open)
      options.current?.parentElement?.scrollIntoView({ block: "nearest" });
  }, [open]);

  function choose(index: number) {
    if (!enabled.includes(index)) return;
    if (onChoose(matches[index].node)) {
      setQuery("");
      setOpen(false);
      setActive(-1);
    }
  }

  return (
    <div className="graph-source-picker">
      <input
        aria-label={label}
        role="combobox"
        autoComplete="off"
        aria-autocomplete="list"
        aria-controls={open ? id : undefined}
        aria-expanded={open}
        aria-activedescendant={
          open && activeIndex >= 0 ? id + "-" + activeIndex : undefined
        }
        placeholder={placeholder}
        value={query}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={() => {
          setOpen(false);
          setActive(-1);
        }}
        onChange={(event) => {
          setQuery(event.currentTarget.value);
          setOpen(true);
          setActive(-1);
          if (options.current) options.current.scrollTop = 0;
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Escape" && open) {
            event.preventDefault();
            event.stopPropagation();
            setOpen(false);
            setActive(-1);
          } else if (event.key === "Enter" && open) {
            event.preventDefault();
            choose(activeIndex < 0 ? enabled[0] : activeIndex);
          } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setOpen(true);
            if (!enabled.length) return;
            const step = event.key === "ArrowDown" ? 1 : -1;
            const position = enabled.indexOf(activeIndex);
            const next =
              enabled[
                position < 0
                  ? step === 1
                    ? 0
                    : enabled.length - 1
                  : (position + step + enabled.length) % enabled.length
              ];
            setActive(next);
            requestAnimationFrame(() =>
              document
                .getElementById(id + "-" + next)
                ?.scrollIntoView({ block: "nearest" }),
            );
          }
        }}
      />
      {open && (
        <div className="graph-source-results">
          <small role="status">
            {matches.length ? `${matches.length} 张匹配卡片` : "没有匹配的卡片"}
          </small>
          <div
            className="graph-source-options"
            id={id}
            role="listbox"
            aria-label={label}
            ref={options}
          >
            {matches.map(({ node, type }, index) => (
              <button
                key={node.id}
                id={id + "-" + index}
                data-source-id={node.id}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={index === activeIndex}
                aria-disabled={!enabled.includes(index)}
                title={node.label}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(index)}
              >
                <span>{node.label}</span>
                <small>{type}</small>
                {connected.includes(node.id) && <small>已接线</small>}
                {node.disabled && <small>已停用</small>}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
