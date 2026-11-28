# 人物库选型 · 2026-11-21

TK Prompt Canvas 的人物卡需要三项数据：可搜索的中英文名、能确认人物身份的正面预览、用于提示词的标准角色标签。考察时把这三项分开核对。跨库以明确的作品和角色标识匹配，角色名相同只作为候选。

## 入选

| 用途 | 来源 | 查到的结果及边界 |
| --- | --- | --- |
| 鸣潮的中文、英文及立绘 | Wuthering.gg | 同一 `denia` 条目有简中、繁中、英文页面，简中页面露出带角色名的图像。库洛英文公告独立核对了 `Denia`。公开页面可查，稳定批量 API 与图片再分发许可仍待确认。 [简中](https://wuthering.gg/zh-Hans/characters/denia) · [繁中](https://wuthering.gg/zh-Hant/characters/denia) · [英文](https://wuthering.gg/characters/denia) · [库洛公告](https://wutheringwaves.kurogames.com/m/en/main/news/detail/4691) |
| 动画角色，现成双语图片搜索 | Waifu Index | 本机经代理实测 `芙莉莲` 与 `Frieren` 返回同一张作品官网立绘，`初音未来` 返回 piapro 的官方角色图。`达妮娅` 查询返回 404。站方描述按 MyAnimeList ID 汇合多个库，站方自报 27,752 个角色记录，其中 12,304 个有中文名。 [芙莉莲](https://waifu.winjiatech.com/zh-CN/characters.php?q=%E8%8A%99%E8%8E%89%E8%8E%B2) · [Frieren](https://waifu.winjiatech.com/en/characters.php?q=Frieren) · [初音未来](https://waifu.winjiatech.com/zh-CN/characters.php?q=%E5%88%9D%E9%9F%B3%E6%9C%AA%E6%9D%A5) · [数据说明](https://waifu.winjiatech.com/en/about.php) |
| 动画角色，适合做本地索引 | Bangumi Archive + CharacterDB | Archive 提供可下载档案。CharacterDB 明确列出 `zh/jp/en/kana`、Bangumi 角色 ID 和作品关系，样例结构没有人物图片字段。立绘应向原条目或经验证的图片字段补齐。番组计划的芙莉莲页面标题是日文 `フリーレン`，单独使用标题会漏中文。此轮 Bangumi 人物 API 的本机请求超时，不能保证可作为常驻在线依赖。 [Archive](https://github.com/bangumi/Archive) · [CharacterDB](https://github.com/chenmozhijin/CharacterDB) · [人物原条目](https://bgm.tv/character/86246) |
| 明日方舟 | PRTS + 游戏数据 | PRTS 给中文词条和图像参考。国服及国际服游戏数据可用角色内部 ID 对齐。Hugging Face 的 `deepghs/game_characters` 实测明日方舟 `index.json`，取到了 `Exusiai`；同一文件也有 `Exusiai the New Covenant`，说明异格需要保留独立条目。 [能天使](https://prts.wiki/w/%E8%83%BD%E5%A4%A9%E4%BD%BF) · [中文数据](https://github.com/Kengxxiao/ArknightsGameData) · [国际服数据](https://github.com/Kengxxiao/ArknightsGameData_YoStar) · [HF 明日方舟索引](https://huggingface.co/datasets/deepghs/game_characters/blob/main/arknights/index.json) |
| 原神 | genshin-db | 项目文档提供游戏内各语言、查询方法与图像字段，适合验证胡桃／Hu Tao等跨语种查询。此轮只核对项目接口文档，未在 Canvas 接入。 [genshin-db](https://github.com/theBowja/genshin-db) |
| 标准角色标签和 AI 预览 | Danbooru + Animadex | 已有证据核实 `denia_(wuthering_waves)`，本机新查 Animadex `denia` 返回 HTTP 200、0 条。Danbooru 只返回标准标签资料时，可以独立显示姓名，预览仍需要专门来源。Animadex 的共享图库图像更适合观察模型能否画出角色，也要标明是生成图。 [Danbooru 条目](https://danbooru.donmai.us/wiki_pages/denia_%28wuthering_waves%29) · [Animadex 项目](https://github.com/zetaneko/AnimaDex) |

Waifu Index 下载页实际提供约 2.54 MB 的中文补充档，经 Clash 下载、在内存解压验证有 12,304 个角色键和 5,426 个作品键。它适合作为 MyAnimeList ID 的中文补充数据，图片需回到人物图像来源核对授权。共同来源的许可声明存在差异，Waifu Index 的文件标记和 aninames 对 Bangumi 原始档案的说明都需要保留。 [中文补充档](https://waifu.winjiatech.com/data/chinese-data.json.gz) · [交叉映射](https://github.com/Rhilip/BangumiExtLinker) · [Hugging Face 英文角色源](https://huggingface.co/datasets/fadhilakbar/anime-characters-dataset) · [Aninames 数据许可分层](https://github.com/ttheme-project/aninames#license-layers)

本轮通过 Clash 对 Danbooru 别名接口直接请求 `达妮娅`、`達妮婭`、`鸣潮` 时均返回 HTTP 403。现有项目历史已核实达妮娅的标准标签。测试本地中文别名时使用隔离索引，故在线响应情况与本地过滤结果分别记录。

## 看过但暂缓集成

| 候选 | 取舍 |
| --- | --- |
| Hugging Face `deepghs/game_characters` | 发布列表列出明日方舟、FGO、碧蓝航线、少女前线、原神等来源。适合补这些游戏的标签和别名，现有说明没有确认覆盖鸣潮。 [数据卡](https://huggingface.co/datasets/deepghs/game_characters) |
| Hugging Face `deepghs/character_index`、BangumiBase、Weeb Alexandria | 前者服务于模型角色生成评测；BangumiBase 是组织名，仍需落实到具体数据表及许可；Weeb Alexandria 的数据卡说明旧 Animadex 图片不在当前运行库。均未验证可用作双语立绘主库。 [Character Index](https://huggingface.co/datasets/deepghs/character_index) · [BangumiBase](https://huggingface.co/BangumiBase) · [Weeb Alexandria](https://huggingface.co/datasets/negativemeta/weeb-alexandria) |
| Aninames、Anime Character Offline Database | 可作为动画别名与 ID 对照底层。多语言数据需看字段及分层许可；能对齐更多别名也不等于获得对应的可用立绘。 [Aninames](https://github.com/ttheme-project/aninames) · [Offline Database](https://github.com/arda-/anime-character-offline-database) |
| AniList、VNDB、Anime Characters Database | 适合作为动画／视觉小说的来源核对。AniList 有原名、别名和图片字段，但该组合不能保证中文覆盖；ACDB 范围偏日系视觉媒体。主项目暂不为它们扩大运行依赖。 [AniList 字段](https://docs.anilist.co/reference/object/character) · [VNDB API](https://api.vndb.org/kana) · [ACDB 数据说明](https://zenodo.org/record/5036479) |
| WuwaTerm、鸣潮数据仓库、GachaData | WuwaTerm 和游戏数据适合核对译名；需单独取得可靠的立绘来源。GachaData 文档要求 API key，可查的公开页面不代表匿名 API 能用，本机匿名请求返回 401。Hakushin 候选端点在本机 TLS 失败，未经验证。 [WuwaTerm](https://github.com/My-Denia/WuwaTerm) · [鸣潮数据](https://github.com/Arikatsu/WutheringWaves_Data) · [GachaData 接口](https://gacha-data.com/api/) |

## 接入顺序

1. 先做鸣潮，再做明日方舟。每条记录固定作品 ID 和角色 ID，单独保存简中、繁中、英文、原名、立绘来源及经确认的 Danbooru 标签。作品名搜索索引作品别名，「鸣潮」与「Wuthering Waves」应进入同一作品集合。
2. 动画先试 Waifu Index 中文补充档按 MyAnimeList ID 接图，Bangumi 和 CharacterDB 扩充别名。优先展示可靠官方角色图。保留来源链接，核对相册、缩略图缓存和再分发分别适用的条款。对没有授权打包的立绘保留来源链接或按源站规则预览。
3. 回归用达妮娅／達妮婭／Denia、鸣潮／鳴潮／Wuthering Waves、能天使／Exusiai、胡桃／Hu Tao、初音未来／Hatsune Miku、芙莉莲／Frieren。验收每个词查询、结果卡姓名和缩略图、错人／异格、断网、无图、一键拖入后提示词里标准标签不变。此清单是接入验收范围，超出上表已实查的样本尚未接通。
