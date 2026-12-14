import { useState } from "react";
import { createPortal } from "react-dom";
import { Copy, Plus, Sparkles } from "lucide-react";
import type { Asset } from "../../shared/model";
import {
  graphRoles,
  graphLayoutSizeForImage,
  type GraphRole,
  type GraphInference,
  type GraphImageSource,
  type GraphModelFailure,
} from "../../shared/prompt-graph";
import type { GraphPromptOptions } from "../../shared/graph-prompt-options";
import { runQuickImagePrompt } from "../core/prompt-graph";
import {
  promoteGraphPromptDefaults,
  resolveGraphPromptOptions,
} from "../core/graph-prompt-prefs";
import { addGraphTextReference } from "../core/workbench-view";
import { useStore } from "../core/store";
import { Dialog } from "./Controls";
import CharacterLookup from "./CharacterLookup";
import GraphPromptSettings from "./GraphPromptSettings";
import GraphModelOutput from "./GraphModelOutput";
import GraphInstructionPresets from "./GraphInstructionPresets";
import { roleHelp, roleLabels } from "./graph-roles";

export type QuickImageRequest = {
  asset: Asset;
  role?: GraphRole;
  source?: GraphImageSource;
  fromGallery?: boolean;
};

const roles = [
  "free",
  "replacement",
  "composition",
  ...graphRoles.filter(
    (role) => !["free", "replacement", "composition"].includes(role),
  ),
] as GraphRole[];

const appError = (error: unknown) =>
  String(error).replace(
    /^Error(?:: Error invoking remote method '[^']+')?: (?:Error: )?/,
    "",
  );

export default function QuickImagePrompt({
  request,
  onClose,
}: {
  request: QuickImageRequest;
  onClose: () => void;
}) {
  const defaults = useStore((state) => state.project.workspace);
  const [role, setRole] = useState(
    request.role ?? defaults.quickPromptRole ?? "free",
  );
  const [character, setCharacter] = useState(
    defaults.quickPromptCharacter ?? null,
  );
  const [target,setTarget]=useState("");
  const [instruction, setInstruction] = useState("");
  const [promptOptions, setPromptOptions] = useState<GraphPromptOptions>();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");
  const [evidence, setEvidence] = useState<GraphInference["wd14"]>();
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [failure, setFailure] = useState<GraphModelFailure>();

  function resetResult() {
    setResult("");
    setEvidence(undefined);
    setStatus("");
    setError("");
    setFailure(undefined);
  }

  async function generate() {
    if (busy) return;
    resetResult();
    setBusy(true);
    try {
      const output = await runQuickImagePrompt(
        request.asset,
        role,
        character,
        instruction,
        request.source,
        request.fromGallery,
        promptOptions, target,
      );
      if ("failure" in output) {
        setFailure(output.failure);
        return;
      }
      if (!output.text.trim()) throw Error("模型没有返回提示词");
      setResult(output.text);
      setEvidence(output.wd14);
    } catch (cause) {
      setError(appError(cause));
    } finally {
      setBusy(false);
    }
  }

  const workspace = useStore.getState().workspace;
  const isDefaultRole = (defaults.quickPromptRole ?? "free") === role;
  const isDefaultCharacter =
    !!character && defaults.quickPromptCharacter?.id === character.id;
  const [, , cropWidth, cropHeight] = request.source?.crop ??
    request.asset.metadata?.crop ?? [0, 0, 1, 1];

  return createPortal(
    <Dialog title="图片快速反推" onClose={onClose}>
      <div className="quick-image-prompt" aria-busy={busy}>
        <div className="quick-image-top">
          <img
            src={"tkasset://image/" + request.asset.id}
            alt={request.asset.name}
          />
          <div>
            <div className="quick-image-controls">
              <select
                aria-label="反推方式"
                value={role}
                disabled={busy}
                onChange={(event) => {
                  setRole(event.currentTarget.value as GraphRole);
                  resetResult();
                }}
              >
                {roles.map((option) => (
                  <option key={option} value={option}>
                    {roleLabels[option]}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="graph-button"
                disabled={isDefaultRole || busy}
                onClick={() => workspace({ quickPromptRole: role })}
              >
                {isDefaultRole ? "当前默认方式" : "设为默认方式"}
              </button>
            </div>
            <p className="hint">{roleHelp[role]}</p>
          </div>
        </div>
        {role === "replacement" && (
          <div className="quick-image-identity"><input aria-label="原图替换位置" value={target} onChange={e=>setTarget(e.target.value)} maxLength={200} placeholder="替换原图里的谁，如左侧、右侧或衣着特征"/>
            <div className="quick-image-controls">
              <strong>{character?.name ?? "选择新人物"}</strong>
              {character && (
                <button
                  type="button"
                  className="graph-button"
                  disabled={busy}
                  onClick={() =>
                    workspace({
                      quickPromptCharacter: isDefaultCharacter
                        ? null
                        : character,
                    })
                  }
                >
                  {isDefaultCharacter ? "取消默认角色" : "设为默认角色"}
                </button>
              )}
              {defaults.quickPromptCharacter && !isDefaultCharacter && (
                <button
                  type="button"
                  className="graph-button"
                  disabled={busy}
                  onClick={() => {
                    setCharacter(defaults.quickPromptCharacter ?? null);
                    resetResult();
                  }}
                >
                  用默认角色
                </button>
              )}
            </div>
            <CharacterLookup
              disabled={busy}
              onChoose={(item) => {
                setCharacter(item);
                resetResult();
              }}
            />
          </div>
        )}
        <fieldset disabled={busy} className="quick-image-model-settings">
          <GraphPromptSettings
            options={resolveGraphPromptOptions(promptOptions)}
            fallbackSize={graphLayoutSizeForImage(
              request.asset.width * cropWidth,
              request.asset.height * cropHeight,
            )}
            onChange={(options) => {
              setPromptOptions(options);
              // 快捷反推是反复使用的面板：把这次选择记成项目默认，下次打开不用再切。
              promoteGraphPromptDefaults(options);
              resetResult();
            }}
            onReset={
              promptOptions
                ? () => {
                    setPromptOptions(undefined);
                    resetResult();
                  }
                : undefined
            }
            onConnectionSettings={() => {
              onClose();
              window.dispatchEvent(new Event("ai:settings"));
            }}
          />
        </fieldset>
        <details className="quick-image-extra">
          <summary>补充要求</summary>
          <GraphInstructionPresets
            name="补充要求"
            value={instruction}
            disabled={busy}
            placeholder="例如保留原图的俯视角度，明确手部位置"
            onChange={(text) => {
              setInstruction(text);
              resetResult();
            }}
          />
        </details>
        <div className="quick-image-controls">
          <button
            type="button"
            className="graph-button graph-primary"
            disabled={busy || (role === "replacement" && !character)}
            onClick={() => void generate()}
          >
            <Sparkles size={15} /> {busy ? "正在反推…" : "生成提示词"}
          </button>
          {result.trim() && (
            <>
              <button
                type="button"
                className="graph-button"
                onClick={async () => {
                  try {
                    await window.desktop.copyText(result);
                    setStatus("已复制");
                  } catch (cause) {
                    setStatus(appError(cause));
                  }
                }}
              >
                <Copy size={14} />
                复制
              </button>
              <button
                type="button"
                className="graph-button"
                onClick={() => {
                  const id = addGraphTextReference(
                    result,
                    roleLabels[role] + " · " + request.asset.name.slice(0, 180),
                  );
                  if (id) {
                    workspace({ editorView: "workflow" });
                    onClose();
                  }
                }}
              >
                <Plus size={14} />
                加入工作流
              </button>
            </>
          )}
          {status && (
            <span className="hint" role="status">
              {status}
            </span>
          )}
        </div>
        {error && (
          <p className="graph-error" role="alert">
            {error}
          </p>
        )}
        {failure && <GraphModelOutput failure={failure} adopt={(text)=>{setResult(text);setFailure(undefined);return true;}} />}
        {result && (
          <textarea
            aria-label="生成结果"
            value={result}
            onChange={(event) => {
              setResult(event.currentTarget.value);
              setStatus("");
            }}
            className="quick-image-result"
          />
        )}
        {!!evidence?.length && (
          <details className="graph-wd-evidence">
            <summary>WD14 初始标签</summary>
            {evidence.map((entry) => (
              <p key={entry.assetId}>
                {entry.tags.join(", ") || "这张图没有超过当前阈值的标签"}
              </p>
            ))}
          </details>
        )}
      </div>
    </Dialog>,
    document.querySelector(".app") ?? document.body,
  );
}
