# 当前交接 · 0.12.1（复用底栏自由拉高 + 多行网格 + 米色默认主题 + 拼图舞台）

0.12.1 成品位于 `release/build-2026-12-05T14-20-47-017Z/win-unpacked`，启动器通过 `release/latest.json` 指向新版（上一版 0.12.0 指针已逐字节备份在同目录 `previous-latest.json`）。正在运行的正式旧窗口保留原状，关闭后从桌面快捷方式重开即可进入 0.12.1。

- **底部复用栏支持自由拖拽调高 + 多行自动换行**：顶部新增 `ns-resize` 拖拽横条（支持上下自由拉高至最多约 65% 窗口高度、双击快速切换高度、方向键微调，默认高度提升至 `158px` 并持久化在 `tk-puzzle-dock-height-v1`）；`画布节点` 改为自适应多行网格并支持纵向滚动，`最近使用` / `星标与组合` 同步支持多行自动换行，几十个节点一目了然。提示条 `.toast` 随底栏高度自动上浮不遮挡卡片。

**默认米色主题（`米色 · 暖纸`，`beige`）**：新增暖米色主题并在应用级偏好 `tk-theme-pref-v1` 及新建项目默认启用（加载旧版深色工程时也会首次自动以暖米色呈现；在右上角「工作区设置 → 外观」中可随时切换 `米色 · 暖纸` / `浅色 · 纸白` / `深色 · 石墨`，并自动跨项目与重开记住）。Electron 窗口启动底色同步改为 `#efe7d8`，避免启动黑闪。

工作流新增「拼图舞台」视图（`[✦ 拼图舞台 ⇄ 节点连线]` 一键切换，状态记忆在 `tk-workflow-mode-v1`，默认仍为节点连线以保持兼容）。拼图舞台与节点连线共用同一个 `project.promptGraph`（Schema 保持第 7 版），所有操作走 `updatePromptGraph` 并支持 `Ctrl+Z` 撤销，切换视图零数据丢失：
- **单图多人 + 主图三区磁吸**：把角色卡或人物组合拖到主图左 / 中 / 右三区时自动写入该连线的 `replaceTarget`（左侧 / 居中 / 右侧，支持点击循环切换或双击自定义），主图底部按位置显示人物角标；拖入图片到主图可一键换底并保留已有并行组。
- **一图多组并行（手风琴 + 跨图复用）**：同一张图可添加多套独立并行方案组（默认展开当前组，其余收起为 40px 汇总条；拖卡片悬停在收起条上 220ms 自动丝滑展开，且展开卡片整卡均可兜底接住落点）；拖方案组左侧手柄到顶部多图胶片条的其他图片上可一键跨图克隆整组人物、参考图与额外修改。
- **直读工作流节点复用 + 自动历史 + 批量快换底栏（零前置手动收藏）**：底栏彻底淘汰空引导式「速抽条」，改为四标签实时工作栏（`画布节点` | `最近使用` | `批量快换` | `星标与组合`）：
  - **`画布节点`**（默认）：直接读取 `project.promptGraph` 现有全部非生图节点（角色卡、人物外观/服装/表情/光影/背景提取卡、文字卡、画布图、组合卡）作为现成卡片，支持按类型筛选与搜索；单击直接接入（不复制重复节点，保留已有提示词缓存），支持切「作用: 当前组 / 本图全组 / 全部组」或点卡上「全组」一键批量接入，拖卡片可直接落位主图左/中/右、换底或任意方案槽位，点「⚙」直开该节点详情。拔出已有生成结果的提取节点时自动保留原节点不被误删。
  - **`最近使用`**：自动记录实际拖放/点用过的角色、工作流节点、参考图、组合与预设（持久化在 `tk-puzzle-history-v1`），免手动收藏。
  - **`批量快换`**：支持全图一键批量换源（把某个被多组引用的角色/参考节点在所有方案组中一次换成另一画布节点，保留站位与顺序，`Ctrl+Z` 一步撤销）、一键把当前组的参考与额外修改同步到本图全部并行组，以及一键把当前整套方案批量套用到顶部所有其他主图。
  - **`星标与组合`**：收纳已保存的 `人物组合包`（`AiConfig.graphCharacterGroups`）与 `★ 常用星标角色`（`AiConfig.pinnedCharacters`）。
- **完整保留既有能力**：方案组直接挂载 `GraphDetails`（WD14 / Skill / 模型 / 尺寸 / Layout）、「复制」与「去生图」（自动连接并打开生图输出节点），零重复实现。

左侧「项目资源」侧栏同步翻新（默认宽 `236px → 296px`，无冗余标题行，单行 5 标签 `素材 [数量] | 画廊 | 人物 | 预设 | 物件` + 导入图标）：
- 「素材」栏压缩筛选区，仅在选中 / 框选 / 有离线图时按需显示多选条；在拼图模式下悬停显示「上台」「+参考」快捷飞牌按钮，支持直接拖拽上台或批量送入舞台。
- 「人物」栏默认切换为 46px 紧凑横向色条标签卡（一键切回头像大卡，持久化在 `tk-character-card-style-v1`），内置置顶「组合 / ★ 常用」条与每卡 `☆/★` 星标及 `+` 快捷飞入。
- 「预设」栏统一收纳 4 个子标签：`节点`（默认，保持兼容）| `人物组` | `额外修改` | `文字`（合并原独立文字模板标签），均支持拼图模式单击飞入与拖拽。

---

# 历史交接 · 0.11.13

0.11.13 成品位于 `release/build-2026-11-28T10-36-47-518Z/win-unpacked`，启动器通过 `release/latest.json` 指向新版（上一版指针备份在同目录 `previous-latest.json`）。正在运行的正式旧窗口保留原状，关闭重开即可使用新版。

工作流的「额外修改」「本步要求」和图片快速反推的「补充要求」共用本机预设。选择预设即按所选方式替换或追加，可以继续手写、清空、编辑或更新预设。删除只移除预设。工作流正文仍随各自卡片保存在项目里，项目格式保持第 7 版。

卡片详情的两个来源入口都可以搜索卡片名、类型、正文和角色触发词。处理卡和组合卡可以「存为节点预设」，并选择是否附带正文。在「项目资源 → 预设」中可搜索、编辑和删除节点预设，也可加入画布或应用到选中的卡片。应用可用 Ctrl+Z 撤销。保存了项目默认 Skill、节点模型、WD14 或 Layout 尺寸时会随预设复用。未指定节点或项目默认模型时，应用后的卡片跟随本机全局模型。

工作流和场景排版都支持在节点上方按住鼠标中键拖动平移。标题、图片、端口、编辑手柄、画廊和场景区域都可作为拖动起点。工具栏和菜单照常可独立操作。在工作流中拖动连线（从传出或接入端口）接近或超出画布四边 64px 边缘区时，画布自动平滑平移并同步更新连线端点，移出边缘区立即停止，可将屏幕外远距节点一次连线完成。

画廊选图/切换原图、悬浮预览、网页拖图、本地素材登记、反推及生图全链路统一使用 `MAX_INPUT_PIXELS`（约 2.68 亿像素上限，单图体积上限 64MB），修复高分辨率或超长条图点击切换时触发 `Input image exceeds pixel limit` 的问题；真正超过安全上限的异常大图会提示中文原因。

项目资源「素材」支持三种视图（标准网格 / 紧凑小图 / 详细列表）、完整比例与铺满裁切切换、状态筛选（全部 / 画布已用 / 未使用 / 离线）、排序、悬浮大图预览与更宽侧栏（上限 500px），偏好自动持久化。离线/失效图片显示明确兜底占位，支持「选离线」「选未用」「反选」一键筛选。

素材区支持「批量框选模式」（全区拖拽拉框 + 边缘自动滚动 + 单击勾选）及普通模式空白处框选、左上角复选框、Ctrl/Shift/Ctrl+A/Del 多选与右键多选保留。删除走唯一场景命令 `asset-remove`（`detach` / `unused-only` / `cascade`），不删硬盘原文件且 `Ctrl+Z` 一键撤销；删除正被画布节点引用的素材时默认可仅移出素材库而保留画布节点正常显示。

节点与素材双向打通：素材栏提供「节点新图自动存入素材」开关（默认开启以兼容既有习惯，关闭后节点新图仅用于节点）；画布上未入库的节点图会在工作流卡片、详情侧栏、右键菜单、多选菜单、画廊节点底部、生图节点回收区及场景属性栏提供「存入素材 / 存入项目素材 / 裁切存为新素材 / 在素材中定位」，素材栏也会提示未入库节点图数量并支持一键全部存入。

# 历史交接 · 0.11.11

MOSS Layout 校验失败后，工作流卡片和详情侧栏可点「查看模型原文」。有两份正文时可切换首次返回和重试返回。若重试遇到网络错误，首次返回仍可看。卡片把最近一次失败原文随项目保存，重新运行成功后清除失败状态。已有合格的提示词仍可用。快速反推在当前窗口直接显示原文。每份原文保留前 16,384 个字符，遇到截断会标注。

工作流处理卡和组合卡的「编辑」侧栏提供扩写 Skill、本节点模型和项目默认设置。图片处理卡还可以启停 WD14 预反推。右键「快速反推」和「换人物」使用同一套项目默认设置。模型可继承全局配置，或从当前连接检测出的列表中单独选择。切换连接仍在「连接设置」中进行。

节点侧栏和图片快捷反推可直接选择本机 DSH、Codex 或额外目录中的 `SKILL.md`。点 Skill 旁的书本按钮可选目录或刷新列表。运行时读取所选文件的最新内容，项目中保存引用和输出格式。MOSS Layout 也会读取该 Skill 的 `references/layout.md`，如果存在。旧项目中已经保存的自定义 Skill 仍可选。点「设为项目默认」给其他节点和快捷反推复用。「恢复项目默认」清除本节点单独设置。

场景画布、MOSS Layout 和工作流输出尺寸共用比例与倍率控制。可手输宽高、互换、按当前长边换比例，或用 1536 长边选比例。倍率按钮以当前宽高为基准，点击前显示计算后的像素值。历史生图工作流的原始尺寸继续沿用其原参数。

工作流中右键空白处可在指针处添加节点或粘贴，也可适配视野、整理节点、显示或隐藏连线。右键节点可编辑或查看所引用的图片。Shift+F10 可呼出对应菜单，连线右键保留单条断开操作。

侧栏画廊和画廊节点共用悬浮预览。鼠标停留约 300 毫秒显示大图，预览可直接选图或打开原图。画廊工具栏的「悬浮预览」按入口分别记忆。图源缺少中等尺寸图时，只在悬浮后读取原图，并在本机缩成最长边 1200 像素。超出预览体积或尺寸限制时保留缩略图，并可点「放大查看」单独加载。列表缩略图只在接近可见范围时请求，重复在途请求合并，已读缩略图和预览图复用内存缓存。线上画廊沿用已连接的 Toolkit 取图服务。

OpenCode Go 直连模型列表同时识别 `image` 和 `image/*` 类型。图像模型返回残缺 JSON 时，已有完整的单条 `description` 可继续使用。实际模型调用和验证见 [VERIFICATION](VERIFICATION.md)。

本机 DSH 的 OpenCode Go 提供商已登记 Grok 4.7 和 Gemini 4 Argon。Canvas 的「连接设置 → DSH 宿主桥接」选择 OpenCode Go 后，可以在节点侧栏检测并选用这两个模型。两者通过 DSH Agent 处理图片，临时会话保存于内存。

反推错误分别提示模型拒绝、服务内容过滤和上游调用故障。DSH 代理报告熔断时，界面显示服务建议的等待时间，原连接及模型选择照常保留。重试仍走所选模型。

# 历史交接 · 0.11.7

侧栏「项目资源 → 画廊」与工作流里的「画廊节点」共用连续浏览。向下滚动接近底部会按需加载下一页，前面的图继续保留；底部可在已浏览页中直接跳转，也保留上一页、下一页和手动「加载更多」。图源有重复帖子时按图片键去重，重复游标和全重复页停止自动续页。项目素材图源也分批连续展开。

每个图源、每个画廊节点分别保留搜索草稿、已应用词与筛选、已加载页、当前页、滚动位置和缩略图选择。重开侧栏、停用恢复节点或关闭重开应用，会从自有 data 目录的 `cache/gallery` 分页元数据恢复，不必重新请求前面所有搜索页。缓存不批量下载原图；缩略图和原图仍使用现有取图服务。旧版仅记住最终页的记录先恢复该页，跳到其他旧页时才按需取图。

搜索或切换来源会取消该画廊的过期请求，不影响其他画廊节点。续页失败保留现有图片并提供原页重试，刷新失败也保留旧结果。刷新只重新获取当前页，其他已加载页复用缓存。图片预览框预先固定比例，避免懒加载引起列表高度变化、重开后滚动漂移。隐藏原生界面验收及发布边界见 [VERIFICATION](VERIFICATION.md)。

0.11.7 成品位于 `release/build-2026-11-22T17-04-53-505Z/win-unpacked`，原启动器读取 `release/latest.json`。正式旧窗口保持运行；用户方便时关闭后，从原入口重开即可使用。源码 192 项单测、成品桌面 32 项、成品连续图库 6 项及真实 Safebooru 两页浏览均已验证，范围和原生截图在上述验证记录中。

# 历史交接 · 0.11.6

「换人物」可以直接接原图和一个或多个人物提示词节点，旧工程里已连好的人物处理节点也会自动采用。原始构图也可以从文字接入，文字路径优先用「构图」处理卡，否则用第一条普通文字来源。右侧详情显示每条线的用途，通过行内人物按钮可切换人物或补充参考，也可从下拉选择画布上的节点，无需重复接线。每个人物来源可以填写「替换原图里的谁」，用站位、服装等可见特征定位。未指定对象时，模型按画面顺序匹配，顺序可以用来源旁的箭头调整。

选用「DSH 宿主桥接」时，反推经 DSH Agent 执行。已安装的 Canvas 组件源目录为 `D:/TK_Prompt_Canvas/dsh-canvas-agent`。临时对话仅保存在内存中，完成后释放。桥接状态显示「Agent 临时会话」。直连仍在同一下拉菜单中，见 [AI 连接方式](ai-transport.md)。

工作流处理卡和快捷反推共用视觉接口。直连视觉模型返回空正文时，用同一原图、角色和模型重试一次。上游报告耗尽输出长度时提高单次重试预算。再次空白会显示模型名和原因，服务明确过滤或拒绝则直接显示结果状态。模型思考内容不作为提示词。OpenCode Go 的 DeepSeek V4 直连在「AI 描述助手 → 视觉反推」显示可编辑的思考强度，发送已保存的选项。

「工作流 → 画廊节点」会新建或聚焦已有画廊。节点内切换在线图源或项目素材，点缩略图即可设为该节点的图片输出。搜索、翻页和切换图源时保留当前输出。点击当前输出缩略图查看原图。重新点图保留原有连线，依赖旧图的提示词待更新。

侧栏画廊、画廊节点和项目素材的缩略图都支持右键「放大查看」。打开原图后，点击右上角的 X 或按 Esc 关闭，回到当前浏览位置。

「项目资源 → 素材」右键图片可选「快速反推」或「换人物」。普通图片引用卡的右键菜单和画廊节点底部也有同一入口。侧栏和画廊节点的缩略图可右键或按 Shift+F10 直接「快速反推」或「换人物」。在线图会取原图进入同一反推面板，可在侧栏的菜单直接归档或加入画布。快捷反推本身无需预先归档和接线。反推方式、角色、补充要求和可编辑结果集中在同一面板。处理方式与默认角色按项目保存，可从面板改选，模型与阈值沿用「反推设置」里的原有配置。生成直接复用工作流的 WD14 和视觉模型，结果可复制，也可显式作为文字来源加入工作流。生成过程不写入临时节点或连线。

「AI 描述助手 → 视觉反推」可选读取 DSH 静态配置后直连、手动填写 OpenAI 兼容 API，或启用 DSH 宿主桥接。静态直连只读本机提供商配置和凭据，OpenCode Go 自动附带 API 会话标识。直连高级设置可手动指定会话标识和模型 ID。「检测连接」可在模型留空时读取当前提供商的实际列表，结果直接进入模型下拉。超过 12 个模型时可按名称或 ID 搜索。提供商明确声明输入类型时显示「支持图片」或「文本」。手动兼容 API 使用同一个选择器，未提供模型列表的服务仍可在高级设置填 ID。选择模型后点「保存设置」应用。

「工作流 → 生图」可直接点「读取最近出图」，也可以选择已保存的「完整历史」模板。节点没有接入提示词时，复跑原始 API 图。接入提示词时，只替换能唯一辨认且各采样段共用的正向编码入口，预览可展开完整 API JSON。独立生成工作室可在「工作流与提交预览」选择同一模板和正向来源。历史模板保存原参数、原输出目标和 ComfyUI 编辑器布局；原图由工作流中的输入决定。

工作流卡处理图片时，先用 WD14 给同一原图或裁剪区打标，再把图和初始标签交给 LLM。完整提取默认保留达到阈值的角色标签，构图、表情、服装等按各自范围提取，换人以指定的新人物来源为准。在处理卡详情可展开「WD14 初始标签」。旧的图片处理结果会标成「等待更新」，点「生成本步词」重新处理。模型无法识别身份时，详情会提示可连接角色卡。纯文字支线无需 WD14。

从左侧项目资源或画廊拖图，第一张引用卡的左上角落在鼠标松开处，打开用途菜单也会保留该坐标。点「处理这份参考」后在画布上点击指定位置，处理卡会自动接线。按 Enter 自动放在参考旁，Esc 取消。手动放置和资源拖入都保留原来的视角及缩放比例。

在工作流空白处按住 Ctrl 用左键拖框，会选中框碰到的节点。拖其中一个节点的标题可一起移动，Delete 批量移除，Ctrl+Z 撤销。Ctrl 点击单个节点可增减选中项。

「项目资源 → 画廊」的缩略图可直接拖入画布。工作流里的图片加入、拖放和粘贴共用用途菜单。选仅添加图片会建引用卡，其他选项会同时建立已接线的处理卡。换人物使用该图片作为原图，再从详情选新人物。参考表情提取眼神、眉眼、嘴部动作和情绪。场景排版仍直接放置图片。

「项目资源 → 画廊」和画布的角色搜索共用双语联想。可输入 `莱瓦汀（明日方舟）`、`laevatain_(arknights)` 或标签片段。候选显示标准标签、中文名、类别和可用帖数。多标签只替换光标处的标签，支持鼠标、上下键、Tab 和 Enter。画廊自动续上次使用的图源，每个图源分别保留搜索草稿、正在显示的关键词、已应用的筛选、页码、滚动位置和当前缩略图选择。项目资源重开时恢复同一标签页。搜索框旁的时钟按钮会打开当前图源最近 12 条搜索，点击直接重搜，可删除单条或清空此图源历史。旧版已经记录的搜索继续显示。图源列表暂读不到时仍显示上次的选项和输入，用「刷新画廊」恢复取图。D 站首次搜索无结果时尝试一次拼写纠错，结果旁显示实际匹配的词并保留输入框原词。画廊节点各自记住浏览条件，与侧栏共用按图源保存的搜索历史。

「筛选」收纳原生分级和各图源支持的条件。D 站支持四种分级多选、时间、评分、收藏、像素、方向、图片格式和排序，另有本周热门、高清壁纸、竖图和 GIF 预设。Pixiv 支持收藏、关键词范围和榜单，C 站为无关键词浏览，使用自己的分级、时段和排序。已应用条件可点击移除，重置会恢复各源默认分级。

工作流节点右下角可以拖动改宽高。节点尺寸、位置和生图输出尺寸各自独立。右键可还原节点尺寸。点节点图片打开原图预览，可在适应窗口和原始像素之间切换。

标题栏眼睛或 Ctrl+M 可把节点停用并折叠。停用节点不会运行，也不会把旧结果或原图传给下游。原连线保留为虚线，恢复节点可继续使用。已经发给宿主的生图任务仍按队列状态继续。

「项目资源 → 画廊」通过现有本机 ComfyUI 的 Toolkit 2.37.0 画廊接口支持六个图源，面板用 Canvas 原生控件。可切换来源、浏览全年龄结果、看大图、加入画布或只存项目素材。归档时下载原始位图并保留来源、已有标签及提示词，归档后可离线复用。C 站为浏览入口，按源能力隐藏关键词输入。无需重启或重新部署 ComfyUI。

工作流画布默认用鼠标滚轮围绕指针缩放。拖空白处平移，Shift 加滚轮左右平移。点击或右键输入端的「N 路输入」可按来源断开单条连线，菜单显示原图、新人物或来源编号。仍可右键线身断开，Ctrl+Z 可撤销。

工作流画布的「生图」节点保存独立模板。可从顶部添加，或在上游卡的「下一步」选择。从节点选已保存的文生图或图生图模板，也可导入 API JSON。普通模板按项目绑定生效，图生图可额外连接一张原图；换人物处理结果传来的原图也能自动识别。节点内预览、确认、回收。文生图模板提交提示词，图生图在确认时上传原图。

公开网页的图片可以拖到工作流或场景排版的落点。工作流会建图片引用卡，文件保存在数据目录的 library/web，素材记录来源地址。AITag 图库禁止拖动缩略图，从作品详情的大图拖入即可。其他网站需由浏览器提供可访问的 HTTP(S) 图片地址。网站不提供图片拖放数据时，可在浏览器复制图片，再到画布按 Ctrl+V。

处理卡下拉默认完整提取，可切只取构图、换人物或具体方面，悬停显示范围。处理结果可以直接送入生图，也可以用「下一步」添加组合或输出。按 `L` 或点右端口，再点亮起的整张卡即可接线。也可拖线到卡片或空白处。左端口悬停时显示接入来源，换人区分原图与新身份。Ctrl+D 复制节点和它的输入连线。Ctrl+Enter 运行当前节点，Ctrl+C 复制现有提示词，F2 重命名，Delete 移除，Shift+F10 打开菜单。方向键微调位置，Shift 加大步长。文本输入时键照常编辑文本。

人物列表一直显示姓名与作品。在现有索引已经提供匹配中文别名的情况下，可直接用中文查询。外部图库选型见 [人物库选型](CHARACTER-SOURCES.md)。

图生图换角验收工程把构图参考、达妮娅身份、已提交的提示词和实际出图区一起保存。相应的构图、背景与细节检查见 [VERIFICATION](VERIFICATION.md)。

## 0.10.0 · 无限工作流

默认工作流视图是无限画布，继续兼容原来的场景排版和 MOSS Layout。引用、提取／改写、组合、输出卡共用同一个持久化 DAG。工作流与旧场景同属一个项目，场景命令提交图变更，移动卡片、改变视口不重新请求模型。项目版本 7，旧项目首次保存有 `.before-v7-*` 字节备份。

从图片点「换人物」会接好原图、换人步骤、独立输出卡。选新角色或指定人物参考图后直接生成，原图提供机位、景别、姿势、服装、光线与背景。原图身份与新身份是不同输入。生图预览能识别通向采样 latent 的 LoadImage，确认提交后使用已登记的原图。图生图中姿态保持程度由工作流决定。

真实四图、换人和 GPU 对照记录见 [VERIFICATION](VERIFICATION.md)。现成旧窗口继续由用户自行退出和重开。

# 历史交接 · 0.9.3

0.9.3 只做一件事：**模型输出不再因为格式不合预期被整份丢掉**（「拦截=0 收入」，用户原话）。旧逻辑里 JSON 解析失败、缺 nodeId、缺细分框、中文描述、标签串、超长都会抛错，那一路就白跑一次请求；现在这些统统进「能救则救」通道，救完把问题记成可见的 warnings。

新增与改动：

- `shared/json-salvage.ts`（新）：`salvageJson()` 剥代码围栏、跳过 JSON 前的说明文字、把被 max_tokens 截断的输出截到最后一个完整闭合位置再补齐括号、去尾逗号、归一智能引号；`plainTextReply()` 在模型完全没给 JSON 时把正文当描述。**先按原样试解析，失败才动手修**，避免把本来就合法的输出记成「修正过」。
- `shared/ai-presets.ts`：`normalizeAiDescription()` 取代「校验即拒收」——坐标标记（`<|box|>`、`bbox: [...]`）、结构残留、超长、标签串、中文都只记 issue；`validateAiDescription()` 降级为薄包装（normalize 后为空才抛）。句子过多只提示不截断。
- `shared/ai.ts`：`AiItem.warnings?` 与 `AiJob.warnings?`（「模型输出被自动修正或忽略的部分；有内容不代表失败」）。
- `electron/ai.ts`：`attempt()` 返回 `{result, items, warnings}`；`parse()` 里 JSON 走 salvage、单来源可退化为纯文本、缺 nodeId 自动补、未知/重复 nodeId 只跳过、缺细分框只记 warning、`finish !== "stop"` 记一条「上游截断」、单来源只回整图摘要时把 `summary.caption` 落到该节点；只回摘要没有任何 items 的回复也不再作废。
- `backend/worker.py`：`finish != 'stop'` 不再丢正文，改成把 `finish` 一起回传（上层记提示）；`MissingSessionID` 文案改为指向「连接方式 → DSH 宿主桥接」。
- `backend/bridge.py`：结束帧丢了但正文已收到时返回 `finish: "stream-ended"`，不再整份丢弃。
- `src/components/PromptDock.tsx`：结果面板新增「已自动修正（内容仍可用于画布）」区块与独立计数按钮（`查看自动修正提示`），**不混进失败计数**。

改这条链路时的硬约束：`shared/` 与 `electron/` 里的正则/转义只能用 `edit`/`write` 工具写。用 python heredoc 拼 TS，`\b`、`\uXXXX`、`\n` 会被展开成真实控制字符（0x08、真实换行、真实汉字），表现为「正则永远不匹配」或 `TS1002`，且肉眼看不出来，必须 `od -c` 才能确认。

# 历史交接 · 0.9.2

先读 [0.9.0 功能、查证接口、实测边界](RELEASE-0.9.0.md)。人物素材库支持实际预览/拖放/扩写；`electron/character-research.ts` 优先 Danbooru 中文别名与 category 4 标准标签，必要时复用现有 DSH 搜索池和所选模型做有来源的查询循环，再查 Animadex。不能让模型凭记忆音译角色，也不能把查询请求成功当成身份确认。

`shared/prompt-output.ts` 为反推和创作共用的独立文生图输出约束。参考图不给生成底模，必须把构图/姿势展开为具体描述；不能输出「保持原图构图」。`CanvasResize.tsx` 的 DOM 边缘手柄仅作预览，释放通过已有 canvas 命令提交；MOSS 和 PNG 跟随尺寸，图片几何不缩放。

schema 6，v1–v5 首次保存前字节备份 `.before-v6-*`。必须运行带隔离 data、--tk-e2e、TK_CANVAS_BACKGROUND_TEST=1 的隐藏验收；已实测 invisible/unfocused/nonfocusable。用户要求不占前台，发布只更新 latest，正式旧窗口不关闭、不激活、不重启。禁止直接运行会显示窗口的旧验收命令。

新增验证命令：`test:background`、`test:canvas-resize`、`test:characters`；后者需要真实复杂参考工程、已有本地字典、7890 代理和 DSH 0.2.4/OpenCode 模型。来源、调用数、真实内容误差分别见 release 文档；旧 ComfyUI 严格布局限制仍然存在。

# 历史交接 · 0.8.0

先读 [0.8.0 本轮功能和实测边界](RELEASE-0.8.0.md)。新增 1,281 物件 / 27 类 / 6 库、真正无源图区域创作、角色标准 token 与结果弹窗 Portal。延续 schema 5 和唯一场景命令，原工程与宿主只读；禁止重新加入候选审核或公共风格。源图反推仍为 WD14 → LLM，区域创作单独走 LLM。最新发布指针为 release/latest.json，完整包验证见该 build/acceptance.json。

本轮 ComfyUI 对照按用户要求保留 Merge/LoRA/Spectrum，人物与香蕉随交换 bbox 改位，但 18 物件精确布局尚未通过。不能把历史纯文本模式归咎于用户直接粘贴的结果，不能宣称严密布局完全实现。

## 历史 · 0.7.1

先读 [0.7.1 修复与官方来源](RESULTS-0.7.1.md) 及 VERIFICATION 最上方。最新包 `release/build-2026-11-04T05-04-28-952Z/win-unpacked`，latest 与三启动入口均指向 0.7.1；已从根启动器正常启动正式窗口，119 素材 / 3 对象和连接设置不变。原生点击完整提示词成功，官方 Skill 来源查看窗已打开供用户核对。16 文件正式备份在 `D:\TK_Prompt_Canvas_Data\.backups\before-0.7.1-1793769276515`。完整验收见 build 内 acceptance.json。

关键新增入口：`shared/prompt-content.ts` 统一编辑结果和 MOSS caption 中的标准角色拼写；`shared/wd14-result.ts` 不再把下划线角色名改成英文姓名。Layout 实际请求冻结完整官方 SKILL.md + references/layout.md；官方原始文件、Apache 许可和 SHA-256 清单在 skills/moss-image-prompt-enhancer。应用处理预设与辅助规则不能再叫官方 Skill。仅 WD14 的初始词不伪装为 LLM 最终描述。底栏 header 必须 no-drag，窗口拖动只能作用于 app 的顶级 header。

144 单元、包内桌面32、三图隔离回归4、真实漫画/WD14/OpenCode8、启动链3通过。新真实检查中女孩身份为人工确认，不能宣称 WD14 自动识别。格式成功不代表模型视觉内容全部正确。

以下为历史交接，不能覆盖当前状态。

# 接续开发入口 · 0.7.0 直接反推结果

## 最新 · 2026-11-04

先读 [0.7 职责、用户交互约定与验证](RESULTS-0.7.md)。本版按用户最新要求取消候选审核；底栏是真实缩略图、可编辑 WD14 初始标签/LLM 最终结果与完整 MOSS，右栏建议/参数与图层分开。删除 `AiCandidates` / `shared/ai-apply.ts`，新入口为 `shared/ai-results.ts`。移除公共风格/全局构图编辑和必填条件，MOSS summary 根据局部内容汇总。

schema 5，迁移前 `.before-v5-*` 字节备份；初始标签与最终结果分开持久化。轮询使用唯一场景命令直接写回，已消费任务记录在 workspace，不能在撤销后悄悄重做。用户修改初始标签后，下一次 LLM 使用修改值。主输入保存选区建议，不把 Skill 系统规则填进建议框。

真实测试发现并修复两类“不显示”原因：结果被留在审核池；OpenCode 把联系表中被截断的 UUID 缩成前缀。改为短请求内编号并精确映射。模型落定与提交冻结修复“已选却为空”。真实复杂漫画 6 目标已通过实际 WD14 + OpenCode bridge，记录 `test-results/direct-real-1793736601056`。140 单元、32 桌面、9 区域通过。正式发布状态以 `release/latest.json` 与最新 VERIFICATION 为准。

修改前源码备份 `.snapshots/direct-results-1793735328865/manifest.json`，165 文件逐项校验。原 TK/Anima 仓库始终只读。

已发布 `release/build-2026-11-03T20-23-58-457Z/win-unpacked`；latest 指向 0.7.0，50 编译文件字节核验。最终真实反推7、桌面32、Agent3、启动器3与正式副本兼容4项通过，详见 VERIFICATION 最新节。用户随后正常保存关闭旧窗口；新做15文件校验备份 `D:\TK_Prompt_Canvas_Data\.backups\before-formal-open-v5-1793765835051`，从固定根 exe 启动正式0.7。accessibility 确认119素材/3对象/三个 WD 标记；历史任务恢复了每图初始标签与最终描述。recovery 和实际项目均已自动保存为 schema5，迁移备份逐字节等于刚关闭时的原文件；场景几何、素材、身份、连接设置及旧任务不变。证据为该 build 的 `formal-upgrade-1793765835051.json`，正式窗口保留打开。sky 读取可用，但点击与按键仍报 GetCursorPos 拒绝访问，因此未声称额外的原生编辑或 Ctrl S 成功；以实际 SQLite、备份校验与已通过的包内交互测试为据。不强杀或另换 Windows 自动化路径。

## 历史 · 0.6.0 区域工作台

## 当前交付 · 2026-11-04

用户已确认“LLM 在图片/格内提出人物、物件小 bbox 候选，程序负责源图到画布坐标编译”。另要求用真实复杂图验收。本次按该方式实现 schema 4 区域、四种局部反推、持久保留词、只读角色查库及定向替换、右栏编辑、点击式指导窗、完整 MOSS / 区域编辑联动。先读 [0.6 模块职责与边界](REGIONS-0.6.md)、[最新验证](VERIFICATION.md)、[工具](TOOLS.md)。下文 0.5.x 为历史，不代表当前状态。

独立项目 `D:\TK_Prompt_Canvas`；正式数据 `D:\TK_Prompt_Canvas_Data`。源代码修改前已备份到 `.snapshots/regions-20261104-005943/manifest.json`，143 文件校验。旧打标器/Anima 代码只读，未部署 ComfyUI 插件。

核心入口：`shared/model.ts`、`shared/scene/regions.ts`、`shared/scene/commands.ts`、`shared/ai-apply.ts`、`electron/ai.ts`、`electron/characters.ts`。单一状态所有者仍是 `src/core/store.ts`。`AiStartOptions` 的 pipeline/discoverRegions/replacements 随任务冻结。语义区域与源图碎片分开，不能由来源推出人物身份。旧项目首次写 v4 前逐字节备份。

真实复杂图结果：`test-results/real-regions-1793727850999`，3 来源/5 视图/32 区域。真实 WD14 与 WorkBuddy 均完成；漫画中选择“星野（Blue Archive）”只改选中女孩，其他 31 区域不变，撤销重做通过。模型存在框偏窄、物件合并及个别描述幻觉，逐框误差已记录，不能写“准确性全部通过”。当前真实 ComfyUI 8188 拒绝连接，Animadex 经代理 403，本地压缩索引及中文别名可用。

发布脚本支持 `node scripts/package.cjs --stage`，生成全新目录和 candidate.json，先跑包内回归再备份并切换 latest.json；不覆盖旧包。正式版本与启动验收以 VERIFICATION 最新条目及 release/latest.json 为准。

最终正式包为 `release/build-2026-11-03T18-01-59-724Z/win-unpacked`。包内桌面32/区域9/资源8/Agent3/隔离生图3/启动器3均通过；48 个编译产物与包逐字节相同。正式数据已备份并经原生保存升级 v4，119素材/7对象完整保留，正式窗口正在运行。升级前备份在 `D:\TK_Prompt_Canvas_Data\.backups\before-regions-v4-1793729045288`。

额外真实包复验在 `test-results/real-workspace-packaged-1793728858084`。原始真实 LLM 换角的眼色自然语言有错，标签与库一致；人工修正该句及女孩左框后，`reviewed-complex.tkcanvas`、`reviewed-complete-moss.txt`、`actual-reviewed-workspace.png` 保存了可重开成果。`scripts/review-real-results.cjs` 是针对这批实图的明确人工审阅步骤，不可当通用自动校对器。其他模型内容错误仍需审阅。

## 历史 · 0.5.6 接管核查

2026-11-04：用户要求 Codex 接手 DSH 的 WD14 / LLM 词条保留任务，已在原会话完成交接；DSH 明确停止写入，Relay 确认 `running:false`。先读 [本轮接管记录](HANDOFF-2026-11-04-WD14-Codex.md)。119 项单元和两套 TypeScript 检查由 Codex 独立复跑通过；DSH 最后一次真实任务确认为 7/7 完成。**词条保留尚未验收，0.5.6 桌面回归尚未重跑**。下文的 0.5.5 交付段是历史记录，不能覆盖本次核查。

先读项目 AGENTS.md、README、TOOLS、VERIFICATION。需求源为 `C:\Users\Administrator\Downloads\TK_Prompt_Canvas_Agent_Initial_Prompt.md`；用户追加递归导入、网格、按来源 WD14→视觉反推、MOSS、审核式 Agent、现有 ComfyUI 与可视 LoRA 堆。生成必须先预览再由用户确认发送。

## 单一状态与模块职责

- `shared/model.ts`：schema v3，v1/v2 只读内存迁移、首次写入逐字节备份；`shared/bridge.ts`：具名 IPC 契约。旧版拒绝 v3，避免静默丢失新增素材描述。
- `shared/scene/{commands,geometry,fragments}.ts`：唯一场景命令、仿射几何、非破坏性切割。`executeBatch` 原子批处理与 actor 审计；`revision` 用最后审计操作标识版本。不得重新建立 src/core 命令副本。
- `src/core/store.ts`：唯一活动场景和 80 步会话撤销；`batch` 一组命令一个 undo。拖动临时 Konva 变换，释放一次提交。选择、视口不代表第二份场景。
- `electron/main.ts`：IPC、注册资源协议、串行保存、窗口生命周期、独立会话代理；`assets.ts`：原图摘要、只读引用、代理与托管图片；`persistence.ts`：SQLite FULL/DELETE 事务及字节预算修订。
- `electron/imports.ts` / `shared/imports.ts`：递归扫描、持久检查点、暂停继续、终止、500 条分页。cancel 等当前文件收尾，保存终止状态与已接受素材，不允许 resume。`FolderImport.tsx` 唯一轮询与分页消费，替换任务前先收完旧页。标签栏图标导入、31px 进度行，已移除底部巨大导入条和中央空画布提示。
- `AssetBrowser.tsx`：两列虚拟列表、标签/描述搜索与右键菜单。`AssetEditor` 保存名称、caption、类型、标签、分类；默认只修改素材模板，可显式同步未锁定实例，批处理一次 undo。
- `shared/scene/assets.ts`：模板实例化唯一入口，复制描述/类型/裁切/建议大小；不能由同源推断 Entity。`shared/objects.ts`：本地 tk-object-library/1 清单；`electron/objects.ts`：主进程唯一库索引与注册 ID 预览、相对路径边界与摘要校验。ObjectBrowser 不维护第二份场景；放置时才通过公共 add 命令进入项目。
- `shared/moss/vendor`：有许可的 pinned Apache 编译器；`shared/moss/adapter.ts`：场景到官方目标语义。`MossPanel.tsx` 校验、预览、复制与导出。不要复制 GPL ComfyUI 插件。
- `electron/python.ts`：自有 runtime 的 `-I -B` worker，隔离用户 site-packages、限制 JSON-lines 输出、超时/终止。`backend/{tagger,connections,worker}.py`：MIT 预处理、静态 DSH 配置、通用 HTTP。密钥只在 main/worker。
- `electron/ai.ts` / `shared/ai.ts`：来源任务队列、WD14 原图缓存、每源一次视觉请求、候选及请求证据；`AiStudio.tsx` 审核与一次撤销。不得用整个叠图画布替代来源原图。
- `shared/ai-presets.ts`（0.4）：六个**预制 Skill 组**（faithful / wd14-review / moss-regions / fragments / character / objects）+ 六项辅助规则（count-occlusion / fragment-scope / character-detail / object-material / light-space / visible-text，最多选 4）。`composeAiSkill()` 把 base + 主组规则 + 选中辅助规则 + 输出契约拼成 `canvas-skills/2` 快照（内容改为**本机官方 skill 原文**），任务启动即冻结，改设置不影响在跑任务。`validateAiDescription()` 是**确定性格式门**，只判结构不判语义，不要把它当准确率。
- `shared/ai-targets.ts`（0.4）：`aiTargets(project, selection, scope)` 决定反推对象；`scope==="canvas"` 只取已放置的 `project.nodes`（不是全部素材），selection 用 `descendants()`。`reviewableAiItems(project, job)` 复核归属/摘要/锁定/previous，候选只能在复核通过时应用。
- `electron/worker-pool.ts`（0.4）：一个请求占一个子进程，`configure(limit)` 1–8，`call(owner, op, args, timeout, onStart)` 带 owner，`cancel(owner)` 只能取消自己拥有的任务。WD14 与视觉各一个池。
- `electron/ai.ts` 的并发纪律（0.4）：`drain()` 单队列串行取任务；`persist(job)` 按 job 串行写，避免并发进度用旧快照覆盖新快照；配置保存同值不写、写前备份并逐字节校验；失败来源记 `failures` 并保留成功候选；**只有本机回环网关**（`LOCAL_DSH_PROVIDERS = workbuddy` 或 manual 且 url 为 127.0.0.1/localhost）对空正文/超时/网络失败重试一次并记 `request.retry=1`，远端连接不重试。
- `src/core/ai.ts`（0.4）：zustand 单一 AI 状态（config/jobs/chosen/error），`save()` 串行化、`poll()` 去重、`start()` 先保存再启动。场景仍然唯一属于 `src/core/store.ts`，这里不得建第二份场景。
- `src/components/PromptDock.tsx`（0.4）：常驻 44px「提示词工作台」工具栏 + 展开页（画布提示词 / 打标候选 / 身份描述 / MOSS / JSON / 操作记录）。`AiSkillPicker.tsx` 选 Skill 组，`AiCandidates.tsx` 审核候选。底栏 Agent 输入只产出**待审**计划，生图入口只打开预览。
- `electron/loras.ts` / `shared/loras.ts`：Toolkit HTTP、注册目录只读扫描、元数据/真实预览、Canvas 自有组和本地预览覆盖。不要写 Toolkit 配置或依赖其浏览器 IndexedDB。
- `shared/workflows.ts`：严格 API 图、输入绑定、object_info 校验、周期检测、不可变预览；`electron/generation.ts`：导入/历史、10 分钟预览、提交防重、任务轮询、定向取消、原字节回收。`WorkflowPanel.tsx` 先预览再确认。
- `shared/agent/{index,plan,ops,diff,contract}.ts`（0.5）：能力层唯一来源。`plan.ts` 计划评审类型；`ops.ts` 16 个高层 op 编译成规范命令（世界坐标、`width/height` 是目标尺寸、`place` 自动排布 + `origin.y` 续排、`arrange` 要求同父级、编译后 ≤100 条）；`diff.ts` 计划差异与摘要；`contract.ts` 的 `capabilities()` / `guardCommands()` / `AgentPolicy` / `AgentAudit` 被 HTTP 与 MCP 共用。**不要在别处另写坐标换算或校验。**
- `electron/agent.ts`（0.5 重写）：回环服务（随机端口 + Bearer + 禁 Origin 头 + 2MB 体上限 + 120s 超时）、`capabilities/scene/execute/snapshot/plans/audit` 六个端点、审计落盘 `agent/audit/*.json`（裁到 200）、`AgentBridge` 抽象。`policy().direct` 只有在渲染桥存在时才可能为 true。
- `electron/agent-window.ts`（0.5）：`WindowAgentBridge`，把导出/应用请求发到渲染进程（`tk:agent-request`）并按 id 配对回执，超时 45s/20s，窗口没了就 dispose。不要在 main 里自己合成画布。
- `src/agent/bridge.ts`（0.5）：渲染侧桥。导出走 `canvasApi.exportOutput()` 再按 `maxEdge` 缩放成 PNG base64；应用走 `useStore.getState().batch(commands,"agent")`（返回 false 要抛错，不能静默）。`App.tsx` 挂载时安装、卸载时解除。
- `mcp/canvas_mcp.py`（0.5）：外层 stdio MCP 适配器，纯标准库，JSON-RPC 按行收发；只有 6 个工具（capabilities/scene/execute/preview/plans/audit），execute 把 PNG 剥成独立 image 块。**必须保留 `sys.stdout=sys.stderr` 与 UTF-8 reconfigure**，否则 Windows 下协议被日志污染、中文乱码。
- `src/components/AgentPolicy.tsx`（0.5）：直接执行开关（本地乐观状态，避免等 IPC 才翻转）、三个子开关、MCP 复制、审计列表轮询。挂进 `AgentStudio.tsx` 的 aside。
- `src/components/NodeStatus.tsx`（0.5）：选中对象的只读参数区（原始尺寸、世界尺寸、缩放、层级、crop、来源哈希、锁定/可见/参与输出、MOSS label 与整数 bbox、issue）。数据全部来自 `compileScene()`，**不要另写一套 bbox/issue 判断**。挂在 `Inspector.tsx` 的「来源与身份」之后。
- `shared/ai-skill-sources.generated.ts` + `scripts/sync-skills.cjs`（0.5.1）：用 `npm run sync:skills` 从 `~/.dsh/skills` 抽取 skill 原文（按 `##` 分节、剥 frontmatter），记录 `origin`/`license`/`sha256`/`truncated`；`npm run check:skills` 与当前 skill 比对。生成物排除在 Prettier 之外（`.prettierignore`），否则格式化会让校验失败。**不要手改生成物**，改 `SPECS` 里要引用的节。无许可证的 skill（`moss-style-lora-caption`）只引用首段，`quota: 760`。
- `shared/ai-presets.ts`（0.5.1）：`AI_SKILL_VERSION="canvas-skills/2"`，每个 Skill 组带 `sources:[{id,headings}]`，`composeAiSkill()` 依次拼 纪律 → `【官方 skill 原文 · id · origin】` → `【画布输出契约（本项目补充）】` → 辅助规则 → 输出契约，快照另存 `sources` 摘要。
- `shared/guidance.ts` + `src/components/GuidancePresets.tsx`（0.5.1）：可增删改的「指导词预设」，内置由 `fromSkill()` 生成，自定义最多 100 条、名称 ≤120、正文 ≤10000；内置只读。`guidanceSource()` 给 UI 显示来源与 SHA-256。视觉与 Agent 两个输入各挂一份。**内置条数在 0.5.4 收敛为 3 条**（当时是 7 条、含 `builtin-agent`），以本节前面的 0.5.4 条目为准。
- `shared/ai.ts` 的 `isSessionOnlyProvider()`（0.5.1）：`opencode-go`（及 `/opencode/i`）是编码 Agent 会话协议，**裸 OpenAI 兼容直连发图会被 400 拒**；`AiStudio.tsx` 在视觉页显示 `session-provider-warning` 与「改用 WorkBuddy／改用 DSH 宿主桥接」两个按钮，不自动切换连接。
- `backend/bridge.py` + `backend/connections.py` 的 `bridge_part()` + `backend/worker.py` 的 `bridge-status|bridge-models|bridge-annotate`（0.5.2）：本机 DSH 宿主桥接传输。只接受 `http` 回环地址（含端口、不带凭据/查询/片段），`httpx` 显式 `proxy=None, trust_env=False`，SSE 累积 `delta` 并校验 `done` 帧，失败不写候选。宿主插件 `tk-annotate-bridge` 是**外部组件**，本应用不安装、不写宿主目录。见 [ai-transport.md](ai-transport.md)。
- `electron/ai.ts` 的 `bridgeRequest()` 与 `run()` 里的 `bridged`（0.5.2）：把 OpenAI 形状 `messages` 翻成 `{system, prompt, images[]}`；`transport==="bridge"` 时调 `bridge-annotate`、`endpoint` 取 `bridgeUrl`（因此同样享受「本机端点重试一次」）。`shared/ai.ts` 增加 `transport`/`bridgeUrl` 与 `AiBridge` 类型。
- `shared/ai-presets.ts` 的 `layout` 输出（0.5.4）：`AiOutput = "caption"|"tags"|"layout"`，`moss-regions` 改名「MOSS · Layout 区域」并改为 `output:"layout"`，要求每个 `nodeId` 返回 `{label, description}`——`label` 取 `object`／`character`／`text`（对应 `shared/ai.ts` 的可选 `items[].label`，应用时写进节点的 `layoutLabel`），`description` 是**英文对象级 caption**，不写 bbox／坐标／画布尺寸。纪律层 base 同时改成「输出语言默认英文，只有本轮指导词明确要求中文时才用中文，`uncertainty` 可用中文」。「忠实描述 · 通用」的组规则仍写「默认中文」，那是它自己的契约，改语言策略时两处要一起想。
- `shared/ai-presets.ts` 的 `validateAiDescription()` layout 分支（0.5.4）：命中中日韩字符报 `MOSS Layout 要求英文 caption`；长度 >900 字或 >4 句报 `MOSS Layout caption 过长`；逗号切分后 >2 段且每段 ≤3 词（标签串）报 `MOSS Layout 要英文对象 caption，不是标签串`。和 caption／tags 的门一样只判结构，不判语义；新增输出格式时在这里加分支，不要把三种格式的门混进同一条 if。
- `shared/guidance.ts` 内置预设收敛为 3 条（0.5.4）：`builtin-default`（replace 空串）、`builtin-moss-caption`（`moss-image-prompt-enhancer` 的 Choose the deliverable / Develop the image / Caption）、`builtin-moss-layout`（同 skill 的 Layout），后两条走 `fromSkill()` + `skillExcerpt()`，超 10000 字截断。旧的内置条目（Anima 标签格式 / LoRA 标注首段 / 事实优先 / Agent 编辑提示词）已不在列表，代码里搜不到对应 `builtin-*` id；要恢复就把 `BUILTIN_GUIDANCE_PRESETS` 加回去，别在 UI 里特判。
- `electron/ai.ts` 的 WD14 参考上下文（0.5.4）：`tagResultSchema` 增加 `characters`（WD14 CSV category 4 的角色名/作品名），`visionMessages()` 往上下文写 `wd14Candidates{characters, tags(按 scores 降序取前 80), scores, scope:"整张来源图（不是单块碎片）"}` 与 `wd14Usage`（角色名与专有服饰道具优先采用候选写法、图像不支持就写 uncertainty、不得把整图人数与属性复制到每个碎片）。流程仍是 **本机 WD14 ONNX → 同一个 LLM 这一次视觉请求**，没有第二个看图模型；同源碎片共享这一次请求，所以 WD14 只能是整图级证据。
- `src/components/Inspector.tsx` 的 `data-testid="node-prompt"`（0.5.5）：非分组对象的「提示词 / 描述」块移出底部，放到属性检查器首屏（`.prompt-first`，排在 `.inspector-properties` 最前），`aria-label="对象外观描述"`；`prompt`／`region` 类型下面再接「卡片内容」。`scripts/verify-desktop.cjs` 已为它加了检查项，**不要把它挪回「来源与身份」之后**。
- `src/components/AiStudio.tsx` 的 `data-testid="vision-pipeline"`（0.5.4）：视觉页模型下拉下方的常驻说明，写「WD14 只出候选标签（本机 ONNX 分类器）；看图的是同一个 LLM：图片＋WD14 角色名/标签一起进上下文，一次写出描述；没有另外的看图模型」。这是给用户看的口径，改管线时同步改这句。
- `src/components/CharacterBrowser.tsx`（0.9.1）：滚动/尺寸回调**必须先在事件里取值**再 `setView`。把 `e.currentTarget.scrollTop` 写进 updater，会由 React 在下一帧执行时读到已置空的 `currentTarget`，抛 `TypeError: Cannot read properties of null (reading 'scrollTop')`；工程没有 ErrorBoundary，React 19 会卸载整棵根 → 整窗黑屏（0.9.0 用户实际遇到的就是这个）。`scripts/verify-characters.cjs` 已有「滚轮 60 次后 React 根仍存在」的回归项，不要把它改回 updater 写法。
- `shared/prompt-output.ts` 的 `separateCjk` / `hasCjk`（0.9.2）：反推与创作都要求 description 是英文，但模型会把画布中文台词写进去。**不要再用「含中文就拒收整份输出」**——按句/片段拆开，中文进 `text`，英文描述保留；只有整段没有英文时才报错。创作在 `shared/creation.ts`，反推在 `electron/ai.ts` 的 layout 分支，两处都走同一个 helper，改规则只改这一处。
- `scripts/test-capture.cjs`（0.9.1）：截图按窗口真实可见性选择原生 `capturePage`，**不再依赖脚本自身 `process.env.TK_CANVAS_BACKGROUND_TEST`**——脚本 env 与被启动应用 env 是两份，靠 env 判断会在打包场景退回 `page.screenshot` 并 30s 超时。
- `skills/canvas-collage/`（0.5）：给 agent 用的拼图 skill（`SKILL.md` + `references/ops.md` + `references/collage-recipes.md`），用现成 `skill-check@1.2.0` 校验（`npm run lint:skills`，当前 100/100）。`find-skill` 在 npm 不存在（404），未引入。

## 数据安全与复用

正式数据 `D:\TK_Prompt_Canvas_Data`；开发 data 与 test-results 隔离。源图/旧 TK Dataset Studio/LoRA/模型均只读。受管理剪贴板、回收生成图、内置物件、预览覆盖写本应用数据目录。schema v1/v2 首次升级 v3 写入前生成字节一致备份；未知数据库不覆盖。恢复最多 20 份且约 32MiB，至少最新一份；不是永久作品历史。

物件库默认含 10 个 Kenney CC0 家具和 6 个 Microsoft MIT PNG，原字节/许可/来源摘要在 objects/starter；不含生成占位图。外部库清单和图片只读引用，外部库副本描述保存于 Project.assets.metadata。内置物件首次引用按摘要复制到 library/objects，稳定 ID 不依赖发布目录。具体协议见 docs/object-libraries.md。

旧 Studio `E:\claude program\TK-Dataset-Studio` HEAD `461f9fb4d0f096e9a1538e74d610f7b53ef2b63d`，此前和最终只读复查均干净。Toolkit `E:\claude program\ComfyUI-Anima-Batch-LoRA` HEAD `d25fa3947f5baeaa4d5a1e967eca694d01f77d0c`，本轮开始已有 62 条状态，保持原样；不能将其用户改动清理掉。ComfyUI 0.42.4 实际宿主 `127.0.0.1:8188` 由绘世管理，不启动另一主实例。

CPython 基础文件由旧 runtime 只读复制 35 项并逐项校验；site-packages 全新通过指定代理安装，20 项精确版本在 backend/runtime-packages-lock.txt。`python312._pth` 保留本地 site 与 `../backend`；仍必须用 `-I` 排除 Windows 用户级包。不要再用非隔离 metadata 全盘扫描生成锁文件。

## 已验证与下一步

正式包 0.2 的 46 单元 + 43 原生功能检查见 release/verification.json。用户反馈双击失败后，进一步复现 Windows PowerShell 默认 Restricted 拒绝 launch.ps1；之前开发终端与实际桌面启动链不同，不能用 exe 测试替代入口测试。现入口为项目根目录 C# WinExe，读取 latest.json 并直接创建可见应用子进程；桌面 .lnk 直指该固定入口，cmd 也仅调用它，旧 launch.ps1 已在验证备份后移除。没有修改执行策略。

`launcher/Program.cs` 为启动器源码，`npm run build:launcher` 用 Windows 现有 .NET Framework csc 编译；package.cjs 在后续发布自动重建。`npm run test:launcher` 实测 native/cmd/桌面快捷方式三条真实链，含中文空格参数、任意 cwd、错误 Node 模式与重复启动、可见 OS 窗口、保存关闭；证据 `test-results/launcher-1793679499205/results.json`。本次另通过 46 单元/构建/格式与 26 原生回归，应用程序 exe/app.asar 未改。

46 项单元测试；真实窗口覆盖基础 26 项、递归/LoRA/MOSS 6 项、AI 3 项、Agent 2 项、隔离生成协议 3 项、复杂叠图 3 项。来源隔离复杂测试实际跑 2 次 CPU WD14、2 次 WorkBuddy 视觉请求；同源 4 碎片共享一次请求，锁定项不覆盖。路径和正式包证据以 VERIFICATION 与 release/verification.json 为准，不把测试几何图识别当成人物识别精度基准。

后续优先长期作品历史，具体评估见 research/novelai-work-tree.md 和 decisions/0003-work-history.md。当前仅有工作流任务图/状态、AI 候选与项目修订，尚没有分支树、永久完整快照或图片对比 UI。其他待办：缺失源图重定位、便携项目资产打包、持续索引、遮罩与复杂场景内存预算。

已知限制：OpenCode Go POST 返回 MissingSessionID，不能冒充编码 Agent 绕过；WorkBuddy 当前实测可用。Agent 自然语言规划与视觉共享 LLM worker，取消视觉可能使并发规划报错，但不会应用未审核命令。撤销/选择不跨会话；部分缺失/锁定/身份冲突后代拒绝无损重组。分组混合和解组不保证一般图像合成等价。没有商业代码签名或千对象帧率保证。

## 当前交付 0.5.5

`package.json` 版本 0.5.5；`release/latest.json` 的 `version` 为 0.5.5，`executable` 指向 `release/build-2026-11-03T15-12-03-144Z/win-unpacked/TK Prompt Canvas.exe`。0.5.4／0.5.5 改的是**提示词管线**，不是画布功能：Layout 英文输出、WD14 候选进同一视觉请求、选中即见提示词。

源码工作区实测（2026-11-03 23:24）：`npx vitest run` → 25 文件 / 117 测试全过（含 `moss-bbox` 10 项、`ai-layout-gate` 8 项、`agent-wd14-context` 7 项），`npx tsc --noEmit -p tsconfig.json` 通过（exit=0）。桌面检查记录仍为 31 项 / 0 失败（`test-results/desktop-1793717688986/results.json`），`scripts/verify-desktop.cjs` 现已声明 32 项，新增的 prompt-first 项**未运行**。逐条证据与未验证清单见 [VERIFICATION.md](VERIFICATION.md) 的 0.5.5 段——不要把本段的「单元与类型检查通过」当成构建或桌面验证通过。

## 更早交付 0.5

固定桌面入口已指向 0.5（`release/latest.json` → `release/build-2026-11-03T06-56-52-084Z/win-unpacked`）。
19 文件 76 单元 + 64 项真实窗口检查通过；`release/verification.json` 是本次索引，`release/verification-0.4.0.json` 保留上一版清单。

0.5 新增的是**可编程接口**，不是新画布功能：一个能力层（`shared/agent/*` + `electron/agent.ts`）
对外给两个适配器（本地 HTTP、MCP stdio），agent 用 16 个 op 表达意图，编译成与 UI 相同的规范命令。
安全边界：默认待审；「允许直接执行」是本会话开关、不落配置、重启复原；没有渲染桥时直接执行恒不可用；
改生成配置 / 改项目名 / 导入外部素材永久禁止。审计落 `agent/audit/*.json`（裁到 200 条）。

下一步候选（尚未开始）：把 skill 做成可被宿主自动发现的安装包；能力层加 `POST /v1/undo` 与批内分段重试；
快照支持局部区域裁剪（大画布只回传改动区）；`place` 增加按显著性/内容感知的排序；
长期作品历史（分支树、永久快照）仍按 `decisions/0003-work-history.md` 评估。
