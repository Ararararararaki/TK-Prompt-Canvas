# 0001 · 桌面与画布技术栈（2026-11-03）

已核验本地 Node 22.20.0、npm 10.9.3、Python 3.12.14、Git 2.55.0。D 盘可用约 262 GB，目标目录初始化前不存在。

采用已安装并验证版本：Electron 45.2.1、React 19.3.1、Vite 8.3.5、Konva 10.9.1/react-konva 19.3.2、Motion 14.9.0、Zustand 5.0.16、Zod 4.6.7。这些 JS 层为 MIT，Lucide ISC；TS/Sharp 包/Playwright 为 Apache-2.0。Sharp Windows 原生依赖包另声明 Apache-2.0 AND LGPL-3.0-or-later，包含 libvips 8.18.7 等；原 DLL 独立解包、可替换，随附原许可和版本清单。未复制旧项目代码。精确解析和依赖树由 lockfile 固定。Node 满足 Vite/Electron 安装器 >=22.12 的要求。

采用 Electron 自带 node:sqlite，避免额外 SQLite 原生 ABI 和第一阶段捆绑 Python。Python 仅在 Phase 4 推理层加入，保持原文 SQLite/独立推理进程方向。

不采用泛用白板完整 SDK：语义、碎片裁切与统一命令系统需要自有模型。Konva Transformer 操作 scale，本项目明确保存 scale/skew，宽高字段显示 width×scale；不把显示尺寸反复写回源尺寸。分组/解组使用仿射矩阵分解，防止旋转及非均匀缩放丢失。未复制旧 UI 或其 GPL Toolkit 代码。
