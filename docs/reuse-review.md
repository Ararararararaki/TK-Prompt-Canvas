# 复用审查 · 2026-11-03

## TK Dataset Studio

`E:\claude program\TK-Dataset-Studio`，package 0.2.4，HEAD `461f9fb4d0f096e9a1538e74d610f7b53ef2b63d`，MIT，检查与回归后 git status 干净；旧源码/配置/数据库/模型只读。

- backend/tagger.py：复用已审阅的 MIT EXIF、白底方图、BGR/NHWC、CSV 类别与阈值预处理，保留 TK 与 pythongosssss 声明；新项目独立 CPU worker 与缓存。
- backend/connections.py：改造静态 DSH 配置与密钥引用读取，不执行脚本/会话，不复制旧配置；主进程可只读旧 settings 的模型目录字段，未读取旧图片标注数据库作为新状态。
- api_transport/presets/agent_api：研究错误分类、证据和鉴权原则，Canvas 使用自己的通用 HTTP、严格 MOSS 编译、SceneCommand 计划审核，没有整体搬用旧任务系统。
- CPython 3.12.10 基础 runtime 35 文件只读复制并逐项 SHA256 核验，PSF 全文保留；site-packages 全新安装。启动 `-I -B` 防 Windows 用户级包混入，实际 20 包锁定。

## MOSS

官方 OpenMOSS/MOSS-Image Apache-2.0 `1961ca3d111b828e65278656cde0c8f94484f4dd`；社区 moss-image-layout-editor Apache-2.0 `a67b5af7cfcae93fe54675f570af3aa4cd0c7784`。带声明复用其 TypeScript 编译器小模块，官方 Python 仅作差分测试 oracle。Canvas 自有适配器映射世界几何/文字/Entity，201 个随机与边界输入和官方编译结果一致。

ComfyUI-MOSSLayout `f23d29be2eb59ae1840dfa9e92b3612db78c638a` GPL-3.0，仅核对节点协议与已安装 object_info，不复制源码或随包携带。

## Anima / ComfyUI

Toolkit 2.37.0，`E:\claude program\ComfyUI-Anima-Batch-LoRA`，HEAD `d25fa3947f5baeaa4d5a1e967eca694d01f77d0c`，GPL-3.0，原有 62 项工作区变更保持原样。仅现有 HTTP API 复用 `/anima/panel_scan/list`、`/anima/meta`、`/anima/lora/info`、`/models/loras` 与公开节点输入协议。

实际宿主 ComfyUI 0.42.4、`127.0.0.1:8188`；源代码核对定向 `/interrupt {prompt_id}` 支持。读取 450 个 LoRA、61 个保存组及实际预览。Toolkit 浏览器 IndexedDB 的自定义图片无 HTTP 共享，Canvas 提供自有本地覆盖，不读取浏览器用户资料。完整相对路径 + 扩展名构造 `<lora:path:weight:clipWeight>`，不模糊猜测重名资源。

## novelai_local_web

官方仓库 `YILING0013/novelai_local_web`，固定 `d557be6a501957e2962d4ad271102ca6eb91a30a`。根/前端 AGPL-3.0、Flask 子目录 GPL-3.0；仅研究交互、数据边界和测试案例，未复制实现，未引入 Next/MUI/Flask。详细证据与本项目扩展路线见 research/novelai-work-tree.md。
