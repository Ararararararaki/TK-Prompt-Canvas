# 拼图配方

四个高频场景的可复制 op 序列。每条都先 `dryRun` 再正式提交，提交时带 `snapshot: true` 看图。

## 1. 九宫格 / 网格拼图

素材宽度不一致时，先统一单元格再排，比逐张改尺寸稳。

```json
[
  {
    "op": "place",
    "items": [{ "assetId": "A" }, { "assetId": "B" }, { "assetId": "C" }],
    "gap": 16,
    "columns": 3,
    "origin": { "x": 40, "y": 40 }
  },
  {
    "op": "arrange",
    "ids": ["<刚放置的 9 个 id>"],
    "mode": "grid",
    "columns": 3,
    "gap": 16,
    "cellWidth": 360,
    "cellHeight": 360
  }
]
```

要点：

- `place` 的自动排布只保证「不重叠、单元格统一」，精修交给 `arrange` 的 `cellWidth/cellHeight`。
- 素材比例差异大时，`cellWidth/cellHeight` 相同会让部分图被拉伸（`transform` 的 width/height 是**目标尺寸**，不是等比）。
  想保持比例就只给 `width`，让高度按原比例算。
- 超过 3×3 时按 `origin.y` 续排：`place` 返回的 notes 里写着下一批可用的 y。

## 2. 瀑布流（列内堆叠，列高接近）

```json
[
  {
    "op": "arrange",
    "ids": ["<第 1 列>"],
    "mode": "column",
    "gap": 12,
    "origin": { "x": 40, "y": 40 },
    "align": "start"
  },
  {
    "op": "arrange",
    "ids": ["<第 2 列>"],
    "mode": "column",
    "gap": 12,
    "origin": { "x": 420, "y": 40 },
    "align": "start"
  },
  {
    "op": "arrange",
    "ids": ["<第 3 列>"],
    "mode": "column",
    "gap": 12,
    "origin": { "x": 800, "y": 40 },
    "align": "start"
  }
]
```

要点：`arrange` 不打散对象顺序，按 `ids` 数组顺序堆叠；先用 `transform` 把每列宽度统一成同一值，列间距才均匀。

## 3. 漫画分格（切 → 排 → 标注）

```json
[
  {
    "op": "split",
    "id": "<整页 id>",
    "cutsX": [0.5],
    "cutsY": [0.34, 0.67],
    "gap": 8
  },
  {
    "op": "arrange",
    "ids": ["<画格 id…>"],
    "mode": "grid",
    "columns": 2,
    "gap": 8
  },
  {
    "op": "label",
    "items": [
      {
        "id": "<画格1>",
        "layoutLabel": "character",
        "description": "左侧近景，人物侧身看向右侧"
      }
    ]
  },
  { "op": "reassemble", "splitId": "<split 返回的 splitId>" }
]
```

要点：

- `split` 保留原图、祖先与 Entity 关系；切出来的块是**归一化 source crop**，不能由「同源」推断「同人物」。
- `cutsX/cutsY` 是 0–1 的归一化切线，最多各 15 条；`gap` 是切块之间留的缝隙。
- 想改回整页用 `reassemble`，不要重新 `place`。

## 4. 海报式版面（大图 + 侧栏说明 + 文字条）

```json
[
  { "op": "canvas", "width": 1080, "height": 1350, "background": "#eeece8" },
  { "op": "place", "items": [{ "assetId": "HERO", "x": 60, "y": 90 }] },
  { "op": "transform", "items": [{ "id": "<hero>", "width": 960 }] },
  { "op": "place", "items": [{ "assetId": "LOGO", "x": 60, "y": 1200 }] },
  { "op": "transform", "items": [{ "id": "<logo>", "width": 180 }] },
  {
    "op": "label",
    "items": [
      {
        "id": "<hero>",
        "layoutLabel": "object",
        "description": "主视觉：俯视的城市天台，傍晚逆光"
      }
    ]
  }
]
```

要点：

- 先定画布再摆，避免摆完再缩放导致全部偏移。
- 1350 = 1080 × 1.25；若后续要交付给 MOSS，宽高都必须是 16 的倍数，1080 与 1350 都不满足 → 用 1088 × 1360。
- 文字条用 `kind: "text"` 的节点承载，`layoutLabel: "text"` 时 `text` 字段必须逐字填写可见文字。

## 通用收尾清单

1. 每个区域都有 caption（`description`），否则 MOSS 编译报「缺少外观描述」。
2. 画布尺寸是 16 的倍数。
3. 需要排除的元素设 `layoutLabel: "reference"`，或 `participates: false`。
4. 交付前用 `canvas_preview` 取一张 PNG，人眼看一遍再结束。
