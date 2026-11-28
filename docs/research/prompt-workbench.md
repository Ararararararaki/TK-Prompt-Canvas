# 提示词工作台 · 2026-11-03

- TK Dataset Studio：`E:\claude program\TK-Dataset-Studio`，HEAD `461f9fb4d0f096e9a1538e74d610f7b53ef2b63d`，MIT。`backend/jobs.py` 的 Worker / configure / run 分别实现子进程池、WD14/LLM 并发配置、来源流水线。Canvas 适配为 TypeScript 主进程有界池，保留自有隔离 Python runtime；不修改旧工程。
- Anima Toolkit：`E:\claude program\ComfyUI-Anima-Batch-LoRA`，HEAD `d25fa3947f5baeaa4d5a1e967eca694d01f77d0c`，GPL-3.0。`web/js/anima_prompt_agent_widget.js` 第 335–434 行体现 current_prompt、user_instruction、custom_instructions、Ctrl+Enter、候选与 final prompt 的交互；仅借鉴概念，不移植代码，不写入其预存用户改动。
- shadcn 官方 Textarea 与 Tabs：https://ui.shadcn.com/docs/components/textarea 、https://ui.shadcn.com/docs/components/tabs 。通过 `httpx` 显式 `http://127.0.0.1:7890`、trust_env=False 读取，均 HTTP 200。用现有 React 19/CSS 实现清晰标签、tab 语义、焦点与高密度输入，不安装框架或复制组件。

研究不是功能验收；并发、取消、作用范围、保存和真实 WD14 / 视觉请求均需独立测试。
