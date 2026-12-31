import { stageFocusHistory, usePuzzleBus } from "../core/workbench-drop";
import type { Focus } from "../../shared/agent/stage";
import type { Command } from "../../shared/scene/commands";
import { revision } from "../../shared/scene/commands";
import type { AgentRequest } from "../../shared/bridge";
import { canvasApi } from "../core/actions";
import { useStore } from "../core/store";

/**
 * 渲染进程侧的 Agent 桥。
 *
 * 主进程不持有场景、也不能出图，所以「应用命令」与「导出画面」都在这里完成：
 * - apply：走 `store.batch(commands, "agent")`，与人工操作同一条路径，一次一个撤销步。
 * - export：复用 `canvasApi.exportOutput()`（Konva 合成，按 participates 过滤），
 *   再按需缩放到 maxEdge 后回传 PNG base64。
 */

type Snapshot = { png: string; width: number; height: number; mime: string };

const base64 = (dataUrl: string) => dataUrl.replace(/^data:[^;]+;base64,/, "");

async function decode(dataUrl: string) {
  const image = new Image();
  image.src = dataUrl;
  if (image.decode) await image.decode();
  else
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(Error("画布图像无法解码"));
    });
  return image;
}

export async function snapshot(maxEdge: number): Promise<Snapshot> {
  if (!canvasApi.exportOutput) throw Error("画布尚未就绪，无法导出画面");
  const dataUrl = await canvasApi.exportOutput();
  if (!/^data:image\//.test(dataUrl)) throw Error("画布为空，未生成画面");
  const image = await decode(dataUrl),
    width = image.naturalWidth || image.width,
    height = image.naturalHeight || image.height,
    scale = Math.min(1, maxEdge / Math.max(width, height));
  if (scale === 1)
    return {
      png: base64(dataUrl),
      width,
      height,
      mime: dataUrl.slice(5, dataUrl.indexOf(";")),
    };
  const canvas = document.createElement("canvas"),
    w = Math.max(1, Math.round(width * scale)),
    h = Math.max(1, Math.round(height * scale));
  canvas.width = w;
  canvas.height = h;
  const context = canvas.getContext("2d");
  if (!context) throw Error("无法创建离屏画布");
  context.drawImage(image, 0, 0, w, h);
  return {
    png: base64(canvas.toDataURL("image/png")),
    width: w,
    height: h,
    mime: "image/png",
  };
}

export function applyAgentBatch(commands: Command[], focus?: Focus) {
  const before = useStore.getState().project.promptGraph;
  const { activeBoardId, activeGroupId } = usePuzzleBus.getState();
  if (!useStore.getState().batch(commands, "agent")) return false;
  if (focus?.groupId) {
    if (activeBoardId && activeGroupId)
      stageFocusHistory.set(before, {
        boardId: activeBoardId,
        groupId: activeGroupId,
      });
    stageFocusHistory.set(useStore.getState().project.promptGraph, focus);
    window.dispatchEvent(new CustomEvent("agent:focus", { detail: focus }));
  }
  return true;
}
function apply(commands: Command[], summary: string, focus?: Focus) {
  const ok = applyAgentBatch(commands, focus);
  if (!ok) throw Error("命令未应用：对象可能已锁定，或撤销栈拒绝该批次");
  const project = useStore.getState().project;
  useStore.getState().notify("Agent：" + summary,{undo:true});
  return { revision: revision(project) };
}

async function handle(request: AgentRequest) {
  if (request.kind === "export") {
    const payload = (request.payload || {}) as { maxEdge?: number };
    return snapshot(Math.max(256, Math.min(2048, payload.maxEdge ?? 1024)));
  }
  if (request.kind === "apply") {
    const payload = request.payload as {
      commands?: Command[];
      summary?: string;
      expected?: string;
      focus?: import("../../shared/agent/stage").Focus;
    };
    if (!Array.isArray(payload?.commands) || !payload.commands.length)
      throw Error("没有可应用的命令");
    if (
      payload.expected &&
      revision(useStore.getState().project) !== payload.expected
    )
      throw Error("画布版本已变化");
    const result = apply(
      payload.commands,
      payload.summary || "Agent 执行",
      payload.focus,
    );
    const s = useStore.getState();
    await window.desktop.agentPublish(s.project, s.selection, payload.focus);
    return result;
  }
  throw Error("未知的 Agent 请求：" + String(request.kind));
}

/** 在渲染进程安装桥；返回卸载函数。重复调用只保留一个监听。 */
export function installAgentBridge() {
  const desktop = window.desktop;
  if (!desktop.onAgentRequest) return () => {};
  return desktop.onAgentRequest((request) => {
    void (async () => {
      try {
        await desktop.agentRespond(request.id, {
          ok: true,
          value: await handle(request),
        });
      } catch (error) {
        await desktop
          .agentRespond(request.id, {
            ok: false,
            error: error instanceof Error ? error.message : "处理失败",
          })
          .catch(() => {});
      }
    })();
  });
}
