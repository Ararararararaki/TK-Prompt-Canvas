import { useState } from "react";
import { BookOpen } from "lucide-react";
import {
  AI_PRESETS,
  AUXILIARY_SKILLS,
  composeAiSkill,
  type AiPresetId,
} from "../../shared/ai-presets";
import { SKILL_SOURCES } from "../../shared/ai-skill-sources.generated";
import { useAi } from "../core/ai";
import { Dialog } from "./Controls";

export default function AiSkillPicker() {
  const config = useAi((s) => s.config),
    [open, setOpen] = useState(false),
    [error, setError] = useState("");
  const preset =
    AI_PRESETS.find(
      (p) => p.id === (config ? composeAiSkill(config).presetId : undefined),
    ) || AI_PRESETS[0];
  const official = preset.sources.filter(
    ({ id }) => SKILL_SOURCES[id].official,
  );
  const save = () =>
    void useAi
      .getState()
      .save()
      .catch((e) => setError(String(e)));
  return (
    <div className="ai-skill-picker">
      <label>
        应用处理预设
        <select
          aria-label="应用处理预设"
          disabled={!config || !!config.pipeline}
          value={preset.id}
          onChange={(e) => {
            const id = e.target.value as AiPresetId;
            useAi.getState().patch({
              preset: id,
              auxiliarySkills: AI_PRESETS.find((p) => p.id === id)!.skills,
            });
            save();
          }}
        >
          {[...new Set(AI_PRESETS.map((p) => p.group))].map((g) => (
            <optgroup key={g} label={g}>
              {AI_PRESETS.filter((p) => p.group === g).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      {!!config?.pipeline && (
        <small className="hint">
          格式跟随反推模式；可查看来源、原文和辅助规则。
        </small>
      )}
      <span className="ai-skill-summary">{preset.summary}</span>
      <button onClick={() => setOpen(true)} disabled={!config}>
        <BookOpen size={13} />
        {official.length
          ? "OpenMOSS 官方 Skill · 查看原文"
          : "查看本机参考规则"}
      </button>
      {open && config && (
        <Dialog title="Skill 原文与应用处理预设" onClose={() => setOpen(false)}>
          <div className="ai-skill-rules">
            <h3>应用预设 · {preset.name}</h3>
            <p>{preset.rule}</p>
            <h4>实际引用来源</h4>
            <ul className="ai-skill-sources" data-testid="skill-sources">
              {preset.sources.map(({ id }) => {
                const source = SKILL_SOURCES[id];
                return (
                  <li key={id}>
                    <strong>
                      {source.official
                        ? "官方 · OpenMOSS"
                        : "本机参考规则 · 非官方"}
                    </strong>
                    <code>{source.title}</code>
                    <small>
                      {source.origin}
                      {source.truncated ? "（仅引用首段）" : ""}
                    </small>
                    {!!source.revision && (
                      <small>
                        上游版本 {source.revision} · {source.license}
                      </small>
                    )}
                    <small>SHA-256 {source.sha256}</small>
                    {source.upstream && (
                      <small>官方来源：{source.upstream}</small>
                    )}
                    <details>
                      <summary>
                        查看 {source.official ? "完整官方文件" : "引用原文"}
                      </summary>
                      <pre>{source.text}</pre>
                    </details>
                  </li>
                );
              })}
            </ul>
            <details>
              <summary>本次实际发送的完整规则</summary>
              <pre>{composeAiSkill(config).instructions}</pre>
            </details>
            <details>
              <summary>应用辅助规则 · 最多 4 项</summary>
              <div className="ai-skill-options">
                {AUXILIARY_SKILLS.map((skill) => (
                  <label key={skill.id}>
                    <input
                      type="checkbox"
                      aria-label={`辅助规则 ${skill.name}`}
                      checked={config.auxiliarySkills.includes(skill.id)}
                      disabled={
                        !config.auxiliarySkills.includes(skill.id) &&
                        config.auxiliarySkills.length >= 4
                      }
                      onChange={(e) => {
                        useAi.getState().patch({
                          auxiliarySkills: e.target.checked
                            ? [...config.auxiliarySkills, skill.id]
                            : config.auxiliarySkills.filter(
                                (id) => id !== skill.id,
                              ),
                        });
                        save();
                      }}
                    />
                    <span>
                      <strong>{skill.name}</strong>
                      <small>{skill.rule}</small>
                    </span>
                  </label>
                ))}
              </div>
            </details>
            <p className="hint">
              官方原文与应用响应契约分别发送；由程序执行坐标编译，模型填写局部描述。
              应用预设与辅助规则由本项目维护，不冒充官方 Skill。
            </p>
            {error && <p role="alert">{error}</p>}
          </div>
        </Dialog>
      )}
    </div>
  );
}
