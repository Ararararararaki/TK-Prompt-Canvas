# 0.7.1 · 官方 Skill、标准角色标签与完整 Layout

本轮修复用户实际桌面中的三个问题：角色标准标签没有进入最终描述；完整提示词按钮被窗口拖动区吞掉；应用自定义预设被标成官方 Skill。

## 官方文件与应用预设

官方来源为 OpenMOSS/MOSS-Image，锁定提交 `1961ca3d111b828e65278656cde0c8f94484f4dd`，Apache-2.0。通过指定的 7890 HTTP 代理取得原始文件，不回退外网直连。`skills/moss-image-prompt-enhancer/` 保留完整未改写的 SKILL.md、references/layout.md、scripts/compile_prompt.py、LICENSE，以及每个文件的 SHA-256 清单 upstream.json。Python 文件与既有差分测试基准逐字节相同。

`scripts/sync-skills.cjs` 校验官方文件哈希后生成 `shared/ai-skill-sources.generated.ts`。Layout 模式实际系统消息包含完整 SKILL.md 和完整 layout.md，而不是仅引用 Caption 段落；应用契约明确模型负责填写局部内容，文件保存、坐标映射与最终序列化由宿主执行。其余处理预设按列出的原文段落引用来源。

`canvas-skills/4` 是本应用请求协议版本，不能当成 OpenMOSS 的版本。六种处理预设及辅助规则为本项目维护；本机 anima/LoRA 规则明确显示非官方，不虚称上游官方认证。查看入口列出文件路径、上游提交、许可证、完整哈希及原文；官方来源先显示，辅助规则折叠。

## 初次标签到最终提示词

每个目标的 `localWd14` 仍包含该裁剪的初始标签；没有把整幅画布当一张图反推。模型契约明确要求在 description 原样保留角色标准 token，例如 `columbina_(genshin_impact)`。不确定身份放入 uncertainty，不自动抹去角色；明确换角才移除旧身份。

`shared/wd14-result.ts` 保留精确角色拼写，普通标签仍允许以具体原因排除。`electron/ai.ts` 在每个目标最终结果中保留标准角色标签；明确换角从当前标签移除旧角色并写入新角色。局部细分只使用该子区域返回的身份，不从父图复制所有人物。

`shared/prompt-content.ts` 是结果编辑框和 MOSS caption 的统一角色拼写入口。旧项目类别证据缺失时可从已经保留的 namespaced 标签恢复精确拼写；仅派生显示/编译，不批量改写正式项目。仅 WD14 时不会把初始标签伪装成已经完成的 LLM 描述。

## 桌面点击与输出

根因是全局 `header { -webkit-app-region: drag }` 错误作用到结果工具栏。现在只有 `.app > header` 可拖动，结果工具栏及按钮明确 no-drag。验收需同时检查 computed app-region、视图切换、实际剪贴板及完整编译内容；仅 Playwright DOM 点击成功不能覆盖 Windows 拖动区问题。

完整 MOSS 实时汇总有效区域，使用当前几何与编辑内容。保留每个区域 caption 内的标准角色标签和 tags 数组，不合并不同框的人物身份。正式三图快照的三个独立条目通过官方 Python 编译器复核。

## 验收边界

单元测试、隔离正式快照、真实复杂漫画分别验证规则、旧数据兼容、真实推理。真实漫画测试在 WD14 后通过用户编辑入口为女孩区域确认 `hoshino_(blue_archive)`，再检查 LLM 最终结果保留该精确标签，其他人物不串身份；该角色身份是测试中的人工确认，不伪称 WD14 自动识别正确。模型视觉描述的正确性仍需对照实图复核。

Windows 包、正式启动状态与最终测试目录见 VERIFICATION 最新记录。正式数据和原 TK / Anima 项目不作为测试写入目标。
