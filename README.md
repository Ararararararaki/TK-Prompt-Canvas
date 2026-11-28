# TK Prompt Canvas

Windows 本地优先的空间提示词工作台（Electron + React + Konva + MOSS + ComfyUI）。在一个项目内管理参考图、工作流节点、场景排版、局部裁切、人物身份、WD14 / 视觉 LLM 反推、MOSS Layout 编译与 ComfyUI 生图参数。

## 下载与使用（Windows 便携版）

前往本仓库右侧 **[Releases](https://github.com/Ararararararaki/TK-Prompt-Canvas/releases)** 页面：

1. 下载最新版本的 `TK-Prompt-Canvas-v0.11.13-win-x64.zip`；
2. 解压到任意目录（保留完整解压目录，不要单独拷出 `.exe`）；
3. 双击目录内的 **`TK Prompt Canvas.exe`** 即可启动。

便携包已内置独立 Python 运行时与 CPU 推理依赖，**无需另行安装 Node.js 或 Python**。应用本身不随包分发大模型权重或 API 密钥；WD14 模型、视觉 LLM 连接及本地 ComfyUI 按需在软件内配置。

### 数据目录

- 默认数据目录位于程序所在盘符根目录的 `TK_Prompt_Canvas_Data`（例如解压在 `D:` 盘则为 `D:\TK_Prompt_Canvas_Data`），与程序目录分离，后续下载新版覆盖或替换解压目录不会丢失项目与设置。
- 如需自定义数据目录，可通过启动参数 `--data=<目录路径>` 或环境变量 `TK_CANVAS_DATA` 指定。

## 主要功能

### 1. 节点工作流与提示词编排
- 支持参考图、画廊节点、文字参考、角色卡、处理卡（完整提取 / 构图 / 表情 / 服装 / 换人物等）、组合卡、输出卡与生图卡。
- **高效画布交互**：任意节点上方均支持按住鼠标中键平移画布；拖动连线靠近画布边缘时自动平滑平移视口，可将屏幕外远距节点一次直连；支持 `Ctrl` 框选、批量移动/删除、节点停用折叠（`Ctrl+M`）与撤销重做。
- **预设与快速检索**：「额外修改」「本步要求」「补充要求」支持本地正文预设（替换 / 追加 / 更新 / 删除）；节点来源选择器支持按卡片名、类型、正文与角色触发词搜索；处理卡与组合卡可存为节点预设并在「项目资源 → 预设」中一键复用或拖入画布。

### 2. 场景排版、切割与 MOSS Layout 编译
- 源图片只读引用，支持水平/垂直/网格切割（归一化裁切，不破坏原图）与碎片重组，通过 Entity 显式关联跨格人物身份。
- 支持画布框选与视觉 LLM 细分框，程序按真实几何坐标编译官方 MOSS Layout，支持比例与倍率快捷控制；Layout 校验失败时可查看并复制模型原始返回正文。

### 3. 项目资源与画廊
- **项目资源管理**：支持标准网格（完整比例 / 铺满裁切）、紧凑小图与详细列表视图、状态筛选（全部 / 已用 / 未用 / 离线）、排序与悬浮大图预览；支持拖拽批量框选多选删除（保留节点移出 / 仅删未用 / 级联删除，均不删硬盘原文件且支持 `Ctrl+Z` 撤销），并支持画布节点图片与素材库双向同步。
- **多源画廊与内置物件库**：连接本地 ComfyUI Anima Toolkit 接口即可在侧栏或画廊节点内连续浏览、筛选、悬浮预览与导入高分辨率原图（支持最高约 2.68 亿像素 / 64MB 单图）；内置 1,281 张开源透明贴图（Kenney CC0 / Microsoft Fluent MIT）用于快速摆位构图。

### 4. AI 反推、生图与 Agent 接口
- 图片处理先经本机 CPU WD14 打标，再交由视觉 LLM（支持 OpenAI 兼容 API 直连或本地桥接）生成独立文生图描述；支持自定义本机 `SKILL.md` 扩写规则。
- 接入本地 ComfyUI API 格式工作流 JSON 或历史工作流，支持参数与 LoRA 堆预览核对后再确认提交，完成后手动回收出图到画布。
- 内置受控 Agent / MCP 接口（默认待审模式，开启后可在本会话执行可撤销的画布与提示词操作），详见 [docs/agent-interface.md](docs/agent-interface.md)。

## 源码开发与自行打包

如需从源码运行或自行构建 Windows 便携包（需要 Node.js 22+ 与按 `backend/runtime-packages-lock.txt` 准备的 `runtime/` 独立 Python 目录）：

```powershell
npm ci
npm test
npm run build
npm run dev
```

生成 Windows 便携包（输出至 `release/` 目录）：

```powershell
npm run package:dir
```

> 说明：Windows 打包成品未做商业代码签名，首次运行如遇系统提示请确认放行；外网图片/API 请求默认遵循本地 HTTP 代理设置（回环地址 `localhost` / `127.0.0.1` 直连）。

## 开源许可

自有代码采用 [MIT License](LICENSE)。内置物件库与第三方依赖（Electron、Sharp / libvips、MOSS 编译器、Python 运行时及各依赖包）的完整归属与许可文本详见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) 与 `licenses/` 目录。
