import { useEffect, useRef, useState, type RefObject } from "react";
import {
  applyGraphInstructionPreset,
  deleteGraphPreset,
  GRAPH_INSTRUCTION_LIMIT,
  GRAPH_PRESET_NAME_LIMIT,
  graphInstructionPresetsSchema,
  saveGraphPreset,
  type GraphInstructionPreset,
} from "../../shared/graph-presets";
import { presetSaveError, useAi } from "../core/ai";

type Edit = { preset: GraphInstructionPreset; updating: boolean };

export default function GraphInstructionPresets({
  name,
  value,
  placeholder,
  onChange,
  onApply = onChange,
  onBlur,
  inputRef,
  disabled,
}: {
  name: string;
  value: string;
  placeholder: string;
  onChange: (text: string) => void;
  onApply?: (text: string) => void;
  onBlur?: (text: string) => void;
  inputRef?: RefObject<HTMLTextAreaElement | null>;
  disabled?: boolean;
}) {
  const localInput = useRef<HTMLTextAreaElement>(null);
  const input = inputRef ?? localInput;
  const presets = useAi((s) => s.config?.graphInstructionPresets);
  const [selected, setSelected] = useState("");
  const [edit, setEdit] = useState<Edit | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const picked = presets?.find(({ id }) => id === selected);
  const currentText = () => input.current?.value ?? value;

  useEffect(() => {
    void useAi
      .getState()
      .loadConfig()
      .catch(() => setError("暂时无法读取本机预设"));
  }, []);

  async function persist(action: () => Promise<void>) {
    setError("");
    setSaving(true);
    try {
      await action();
    } catch (cause) {
      setError(presetSaveError(cause));
    } finally {
      setSaving(false);
    }
  }

  function save(preset: GraphInstructionPreset, updating: boolean) {
    void persist(async () => {
      await useAi
        .getState()
        .savePresetConfig("graphInstructionPresets", (current) =>
          saveGraphPreset(
            graphInstructionPresetsSchema,
            current,
            preset,
            updating,
          ),
        );
      setSelected(preset.id);
      setEdit(null);
    });
  }

  function apply(preset: GraphInstructionPreset, append = false) {
    setError("");
    setConfirm(false);
    try {
      onApply(applyGraphInstructionPreset(currentText(), preset, append));
      setSelected(preset.id);
    } catch (cause) {
      setError(String((cause as Error).message));
    }
  }

  return (
    <div className="graph-instruction">
      <div className="graph-preset-row">
        <select
          aria-label="额外修改预设"
          disabled={disabled || saving || !!edit}
          value={picked?.id ?? ""}
          onChange={(event) => {
            const preset = presets?.find(
              ({ id }) => id === event.currentTarget.value,
            );
            if (preset) apply(preset);
            else {
              setSelected("");
              setConfirm(false);
              setError("");
            }
          }}
        >
          <option value="">自由输入</option>
          {presets?.map(({ id, name, mode }) => (
            <option key={id} value={id}>
              {name} · {mode === "append" ? "追加" : "替换"}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="graph-button"
          disabled={disabled || saving || !!edit}
          onClick={() => {
            setConfirm(false);
            setError("");
            setEdit({
              updating: false,
              preset: {
                id: crypto.randomUUID(),
                name: "",
                mode: "replace",
                text: currentText(),
              },
            });
          }}
        >
          另存为
        </button>
        {!presets && error && (
          <button
            type="button"
            className="graph-button"
            disabled={saving}
            onClick={() => {
              setError("");
              void useAi
                .getState()
                .loadConfig()
                .catch(() => setError("暂时无法读取本机预设"));
            }}
          >
            重试读取
          </button>
        )}
        {!!value && (
          <button
            type="button"
            className="graph-button"
            disabled={disabled}
            onClick={() => {
              onApply("");
              setSelected("");
              setConfirm(false);
              setError("");
            }}
          >
            清空
          </button>
        )}
      </div>
      {picked && !edit && (
        <div className="graph-preset-row">
          <button
            type="button"
            className="graph-button"
            disabled={disabled || saving}
            onClick={() => apply(picked, true)}
          >
            追加
          </button>
          <button
            type="button"
            className="graph-button"
            disabled={disabled || saving}
            onClick={() => {
              setConfirm(false);
              setError("");
              setEdit({ preset: picked, updating: true });
            }}
          >
            编辑
          </button>
          <button
            type="button"
            className="graph-button"
            disabled={disabled || saving}
            onClick={() => {
              setConfirm(false);
              save({ ...picked, text: currentText() }, true);
            }}
          >
            更新预设
          </button>
          <button
            type="button"
            className="graph-button"
            disabled={disabled || saving}
            onBlur={() => setConfirm(false)}
            onClick={() => {
              if (!confirm) return setConfirm(true);
              void persist(async () => {
                await useAi
                  .getState()
                  .savePresetConfig("graphInstructionPresets", (current) =>
                    deleteGraphPreset(current, picked.id),
                  );
                setSelected("");
                setConfirm(false);
              });
            }}
          >
            {confirm ? "确认删除" : "删除"}
          </button>
        </div>
      )}
      {edit && (
        <div className="graph-preset-editor">
          <div className="graph-preset-row">
            <input
              aria-label="预设名称"
              placeholder="预设名称"
              maxLength={GRAPH_PRESET_NAME_LIMIT}
              disabled={disabled || saving}
              value={edit.preset.name}
              onChange={(event) =>
                setEdit({
                  ...edit,
                  preset: { ...edit.preset, name: event.currentTarget.value },
                })
              }
            />
            <select
              aria-label="预设应用方式"
              disabled={disabled || saving}
              value={edit.preset.mode}
              onChange={(event) =>
                setEdit({
                  ...edit,
                  preset: {
                    ...edit.preset,
                    mode:
                      event.currentTarget.value === "append"
                        ? "append"
                        : "replace",
                  },
                })
              }
            >
              <option value="replace">替换</option>
              <option value="append">追加</option>
            </select>
          </div>
          <textarea
            aria-label="预设正文"
            placeholder="预设正文"
            maxLength={GRAPH_INSTRUCTION_LIMIT}
            disabled={disabled || saving}
            value={edit.preset.text}
            onChange={(event) =>
              setEdit({
                ...edit,
                preset: { ...edit.preset, text: event.currentTarget.value },
              })
            }
          />
          <div className="graph-preset-row">
            <button
              type="button"
              className="graph-button"
              disabled={disabled || saving}
              onClick={() => save(edit.preset, edit.updating)}
            >
              保存预设
            </button>
            <button
              type="button"
              className="graph-button"
              disabled={saving}
              onClick={() => {
                setEdit(null);
                setError("");
              }}
            >
              取消
            </button>
          </div>
        </div>
      )}
      {error && (
        <small className="graph-preset-error" role="alert" title={error}>
          {error}
        </small>
      )}
      <textarea
        ref={input}
        aria-label={name}
        value={value}
        maxLength={GRAPH_INSTRUCTION_LIMIT}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(event) => onChange(event.currentTarget.value)}
        onBlur={
          onBlur ? (event) => onBlur(event.currentTarget.value) : undefined
        }
      />
    </div>
  );
}
