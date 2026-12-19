# TK Prompt Canvas

**TK Prompt Canvas** 是 Windows 上的开源 AI 绘图提示词工作台。用 WD14 给参考图打标，让视觉大模型精修成自然语言或 Danbooru 标签，再把提示词发给 ComfyUI 生图。可以换角色、复用服装与动作卡，也能在画布上排好人物位置，导出 MOSS Layout。

**Image to prompt for Windows** · Tag reference images with WD14, refine captions with a vision LLM, reuse character cards and send prompts to ComfyUI with LoRA presets.

[English guide](README.en.md) · [AI 项目索引](llms.txt) · [查看更新日志](CHANGELOG.md) · [下载最新版本](https://github.com/Ararararararaki/TK-Prompt-Canvas/releases/latest)

| 想做什么 | 从哪里开始 |
| --- | --- |
| 从图片反推提示词、对比之前的版本 | 拼图工作台 → WD14 预反推 → 视觉 LLM 精修 → 提示词历史 |
| 保留构图和服装，批量替换角色 | 拖入角色卡 → 复用服装、动作与构图卡 → 批量快换 |
| 找插画参考或中文搜标签 | 多源画廊 → Danbooru 标签联想、屏蔽词与悬浮预览 |
| 复用 ComfyUI 出图参数 | 生图参数 → 读取兼容的 MOSS PNG 或历史任务 → 调整 LoRA、采样器与分辨率 |

如果想直接在 ComfyUI 里管理 LoRA、浏览输出目录或使用多重画廊，请看配套的 [TK Toolkit（原 Anima Toolkit）](https://github.com/Ararararararaki/comfyui-anima-toolkit)。Canvas 是独立桌面应用，解压即可启动。

## 下载与使用（Windows 便携版）

前往本仓库右侧 **[Releases](https://github.com/Ararararararaki/TK-Prompt-Canvas/releases)** 页面：

1. 下载对应版本的 Windows x64 便携压缩包。
2. 解压到任意目录（保留完整解压目录，不要单独拷出 `.exe`）；
3. 双击目录内的 **`TK Prompt Canvas.exe`** 即可启动。

便携包已内置独立 Python 运行时与 CPU 推理依赖，**无需另行安装 Node.js 或 Python**。应用本身不随包分发大模型权重或 API 密钥；WD14 模型、视觉 LLM 连接及本地 ComfyUI 按需在软件内配置。

### 一键更新

v0.16.14 起，点击右下角 **更新日志 / 检查更新**，确认新版说明后点 **一键更新并重启**。仅打开此窗口时自动检查，可取消勾选，下载需手动发起。旧版用户请先手动升级一次。检查与下载使用本机 HTTP 代理 `127.0.0.1:7890`。

请先等任务完成，在可写的独立目录使用便携版。程序校验 GitHub 提供的 SHA-256 后解压、保存项目并重启。更新到公开版不会合并定制程序。若需回退，退出 Canvas 后从程序目录下对应的 `TK-Update-*/previous` 打开旧版。确认新版可用后可自行删除对应备份。项目与个人库请放在程序资源目录之外。

### 数据目录

- 默认数据目录位于程序所在盘符根目录的 `TK_Prompt_Canvas_Data`（例如解压在 `D:` 盘则为 `D:\TK_Prompt_Canvas_Data`），与程序目录分离，后续下载新版覆盖或替换解压目录不会丢失项目与设置。
- 如需自定义数据目录，可通过启动参数 `--data=<目录路径>` 或环境变量 `TK_CANVAS_DATA` 指定。

## 分类素材

[522 张分类素材的提示词与安装说明](materials/README.md) · 表情、服装、背景、动作、光影和构图。可直接查看标签，便携版中可选运行 resources/materials/install.cmd 从原图源下载个人参考图。

独立画廊需要设置 TK_GALLERY_RUNTIME，或在数据目录放置 gallery-runtime.txt，内容为包含 python 与 ComfyUI 的安装根目录绝对路径。

## 主要功能

### 1. 拼图工作台与节点连线
- 首次启动直接进入拼图工作台，顶栏可切换到节点连线和场景排版。工作台与节点共用工作流。点击「主图历史」即可按缩略图、名称或最近使用查找。
- 下方素材库直接显示现有节点，能新建图文卡、给文字卡配封面，也能存入个人库跨项目使用。单击卡片打开设置，用加号或拖入栏目来添加，带图卡可选“作为主图”。可按实际用途筛选、批量换源、保存组合。
- 同一方案可组合角色、服装、动作、表情、背景、光影和构图。可以暂停栏目，指定只作用于某个角色。默认要求可反复使用，本次要求仅跟随当前方案。
- 点卡片左侧的眼睛即可在当前方案中隐藏它。卡片留在原位，变灰后不参与生成。只绑定给隐藏角色的素材会一起暂停。再点一次恢复，定位、排序和单张开关都会保留。栏名前的勾控制整栏，不会重置单张卡片。切换后重新生成提示词即可。
- 按住 Alt 点击卡片左边的眼睛，仅在同栏独显该卡。再点高亮眼睛恢复原状态，点别的眼睛切换独显。整栏和绑定角色的开关仍然有效。
- 多人换角按看图者的左右标记。在角色旁选择定位，再点主图中的原人物。模型返回正文就直接采用，不因方位或格式重新请求。旧失败记录可从「查看模型原文」点「采用正文」。纯标签无法可靠表达站位，有位置要求时建议用自然语言或 Layout。
- 画廊支持有页码来源直接输入页码跳转。游标来源只能逐批向后加载或回到已读页。搜索提示数量来自标签索引，实际可见数还会受筛选条件、重复和媒体格式影响。
- **节点连线画布**：支持参考图、画廊节点、文字参考、角色卡、处理卡（完整提取 / 构图 / 表情 / 服装 / 换人物等）、组合卡、输出卡与生图卡；任意节点上方中键平移、拖动连线至画布边缘自动平移直连、`Ctrl` 框选与 `Ctrl+M` 停用折叠。
- **暖米色默认主题与翻新资源栏**：默认启用「米色 · 暖纸」外观（工作区设置可随时切回浅色纸白或深色石墨）；左侧资源栏精简为单行 5 标签（素材 / 画廊 / 人物紧凑标签卡 / 统一预设 4 子页 / 物件），拼图模式下悬停即可一键上台或加参考。

### 2. 场景排版、切割与 MOSS Layout 编译
- 源图片只读引用，支持水平/垂直/网格切割（归一化裁切，不破坏原图）与碎片重组，通过 Entity 显式关联跨格人物身份。
- 支持画布框选与视觉 LLM 细分框，程序按真实几何坐标编译官方 MOSS Layout，支持比例与倍率快捷控制；Layout 校验失败时可查看并复制模型原始返回正文。

### 3. 项目资源与画廊
- **项目资源管理**：支持标准网格（完整比例 / 铺满裁切）、紧凑小图与详细列表视图、状态筛选（全部 / 已用 / 未用 / 离线）、排序与悬浮大图预览；支持拖拽批量框选多选删除（保留节点移出 / 仅删未用 / 级联删除，均不删硬盘原文件且支持 `Ctrl+Z` 撤销），并支持画布节点图片与素材库双向同步。
- **多源画廊与内置物件库**：连接本地 ComfyUI Anima Toolkit 接口即可在侧栏或画廊节点内连续浏览、筛选、悬浮预览与导入高分辨率原图（支持最高约 2.68 亿像素 / 64MB 单图）；内置 1,281 张开源透明贴图（Kenney CC0 / Microsoft Fluent MIT）用于快速摆位构图。

### 4. AI 反推、生图与 Agent 接口
- 可选用本机 CPU WD14 预打标，再交由视觉 LLM（支持 OpenAI 兼容 API 直连或本地桥接）生成独立文生图描述；支持自定义本机 `SKILL.md` 扩写规则。
- 在工作台点「生图」直接提交给本地 ComfyUI。可预览采样进度、切换原图与生成图，也可导入 API 格式工作流 JSON。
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
