# 0.9.0 · 人物素材、查证换人、画布尺寸

## 使用

- 左栏「人物」显示已有 Anima/Animadex 索引，可按作品过滤、中文别名搜索，也可切到在线 Animadex。只加载可见人物预览；拖入画布后才创建项目图片、独立 Entity 和标准角色标签。右栏默认切到「区域创作」，填写行为要求后点击「扩写创作」。图片结果仍可直接编辑，完整 MOSS 随编辑更新。
- 图片或局部区域的右栏可以写「把这个人物换成达妮娅，保持原图构图」，点击「开始反推」。仍然先执行对应裁剪的 WD14，随后查证角色并让 LLM 输出最终画面描述，直接写回目标区域。其他区域和几何不变。
- 画布输出范围的右边缘、下边缘和右下角可以拖动。拖动中预览大小，松手一次提交；Esc 取消。16 像素对齐，64–16384 像素，支持撤销/重做。图片位置和大小不因画布尺寸改变而被缩放；导出 PNG、MOSS 尺寸与坐标同步更新。

## 角色查证与联网

`electron/character-research.ts` 负责查证，不再仅依赖名称截取后查询旧的离线字典。

1. 优先请求 Danbooru `wiki_pages.json` 的 `other_names_match`，或英文 `tags.json` 的 `name_or_alias_matches`；仅接受核实为 category 4 的角色标签。保留官方词条的别名、作品、来源和获取时间。
2. 优先使用 wiki 中标为 Default 的立绘元数据；只有它仅标注这一个角色时，才提取发色/瞳色等身份特征。换人时保留当前服装与具体动作，不套用角色默认衣服。
3. 缺少对应时查现有本地/Animadex 索引，再调用现有 DSH `POST /tk-annotate/tool` 的 `web_search_from`。搜索池、凭据和服务实例仍由用户现有 DSH 管理，应用不修改宿主配置。
4. 所选模型根据实际搜索来源继续提出查询、请求 Danbooru/Animadex、选择已返回的角色 ID。最多四轮；英文查询必须出现在查到的来源中，不能只靠音译记忆。程序仅开放这三个读取动作，不把整个 DSH 工具注册表交给模型。
5. 查证结果、查询词、来源和额外模型调用数写在本项目任务记录中。结果直接应用，无打标候选审核流程。

真实接口结果：Danbooru `other_names` 含「达妮娅」，标准标签为 `denia_(wuthering_waves)`；默认立绘的身份词含 `pink_hair`、`blue_eyes`、`hair_intakes`、`ahoge`。本次 Animadex `denia` 返回 0 条，因此不能只依赖 Animadex。

应用外网请求均使用现有主进程显式 Clash 7890 代理，回环 DSH 直连，无外网直连回退。Danbooru 资料缓存一天；断网使用已核实的旧缓存时会附带状态。人物图片预览只存入 Canvas 自有缓存/托管目录，不修改 Anima、原打标器或 ComfyUI。

## 提示词用途

`shared/prompt-output.ts` 定义独立文生图输出约束，反推和创作共用：参考图只供 LLM 理解，不会送给下游文生图底模。模型需要把「保持原图构图」展开为景别、姿态、朝向、手部、前后关系和光线。检测到「same as the reference」「keep the original composition」或「replace X with Y」等依赖原图的话，会带同一图片和证据要求具体重写一次。

Danbooru 标准 token 同时进入模型输入、区域标签和最终 MOSS。原始 WD14 结果独立保留；换人移除旧身份/核心外观冲突词，不能把旧角色标签再次补回去。

## 保存与后台测试

项目升级为 schema 6，新增 Danbooru 来源和别名。v1–v5 只在内存升级，第一次保存前生成并逐字节验证 `.before-v6-*.bak`；SQLite user_version 也变为 6，旧版明确拒绝读取，避免回退到较早修订并覆盖新身份数据。

隐藏验收须同时提供 `--tk-e2e`、隔离 data 和 `TK_CANVAS_BACKGROUND_TEST=1`。窗口始终不可见、不可聚焦且不进入任务栏。不得激活、关闭或自动重启用户正式窗口。

## 实际验收与边界

- `test:characters` 源码 7 项：`characters-real-1793780525661`，真实复杂漫画、文具角色图、人物与羊插画；本地索引/作品过滤/虚拟列表、实际在线人物图片、拖放/撤销、真实 OpenCode 创作、中文角色查证、局部 WD14 换人和编辑/完整 MOSS/保存重开。
- 「鸣潮的达妮娅」未直接命中库后，实际执行 DSH 搜索、两次所选 LLM 查询决策、Danbooru 验证，再做一次最终视觉描述。WD14 初始 39 词保留在独立结果中；仅女孩区域写回，后方男人和其他框的数据保持不变。
- `test:canvas-resize` 源码 3 项：`canvas-resize-1793779888638`。真实复杂画布，右/下/角拖动、Esc、撤销重做、单次命令、MOSS 实际尺寸、实际 PNG 像素尺寸、保存重开。
- `test:background`：`background-1793779882501`；窗口 visible/focused/focusable 全为 false。
- 最终包内验收和完整单元/桌面结果以新 build 的 `acceptance.json` 及 `artifact-integrity.json` 为准。

绑定、几何和保存检查通过不代表每句视觉描述准确。第一轮模型曾把身后男人的手错误写给女孩；加入归属提醒后第二轮能分别描述，但栏杆朝向和被遮挡手臂仍需人工审核。既有 ComfyUI 18 物件严格布局的限制继续保留，本轮没有发送新的 GPU 生图，也没有改 Merge、LoRA 或工作流。

## 官方及现有实现依据

- [Danbooru tag search 源码](https://github.com/danbooru/danbooru/blob/master/app/models/tag.rb)、[wiki 模型](https://github.com/danbooru/danbooru/blob/master/app/models/wiki_page.rb)，实际读取公开 JSON 元数据；未复制上游实现代码。
- [达妮娅标准词条](<https://danbooru.donmai.us/wiki_pages/denia_(wuthering_waves)>)、[Animadex 角色目录](https://animadex.net/?mode=characters)。
- [DSH 官方 Web 架构](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/web.md)、本机 `dsh-search-failover` 0.3.9（MIT）及 `dsh-tk-annotate-bridge` 0.2.4 的读取接口，不复制宿主源码。
- [MOSS 官方 Layout 规范](https://github.com/OpenMOSS/MOSS-Image/blob/main/skills/moss-image-prompt-enhancer/references/layout.md)：坐标与画布尺寸继续由已有官方编译器编译。
