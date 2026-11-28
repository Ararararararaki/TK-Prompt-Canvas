# op 参考（canvas-agent/1）

所有 op 走同一编译层：`ops → 规范命令 → 闸门 → 一次 undo`。
坐标统一是**画布世界坐标**（原点左上、y 向下、单位像素）；组内对象也按世界坐标写。

## 目录

| op                  | 必填                 | 可选 / 默认                                                                                       | 用途                          |
| ------------------- | -------------------- | ------------------------------------------------------------------------------------------------- | ----------------------------- |
| `place`             | `items[].assetId`    | `origin`、`gap=24`、`columns=4`、每项 `x/y/name/entityId/crop/description/layoutLabel` 与视觉字段 | 把画布已有素材放上画布        |
| `arrange`           | `ids`                | `mode=grid`、`gap=24`、`columns`、`origin`、`align=center`、`cellWidth/cellHeight`                | 把已放置对象重新排版          |
| `transform`         | `items[].id`         | `x/y/width/height/rotation/opacity/blend/skewX/skewY/visible/locked/participates`                 | 批量改几何与外观              |
| `crop`              | `items[].id`、`crop` | —                                                                                                 | 归一化裁切 0–1（相对原图）    |
| `label`             | `items[].id`         | `name/description/layoutLabel/promptLocked`                                                       | 改名称、外观描述、Layout 类型 |
| `entity`            | `name`、`ids`        | `description=""`、`color=#7aa2f7`                                                                 | 建立身份并归入                |
| `group` / `ungroup` | `ids`                | —                                                                                                 | 组合 / 取消组合               |
| `reorder`           | `ids`、`direction`   | `up/down/top/bottom`                                                                              | 层级顺序                      |
| `align`             | `ids`、`mode`        | `left/center/right/top/middle/bottom/distribute-x/distribute-y`                                   | 对齐与分布                    |
| `delete`            | `ids`                | —                                                                                                 | 删除实例（受策略开关控制）    |
| `duplicate`         | `ids`                | `offset=24`                                                                                       | 复制                          |
| `split`             | `id`                 | `cutsX[]`、`cutsY[]`（0–1，各 ≤15）、`gap=0`                                                      | 按归一化切线切块              |
| `reassemble`        | `splitId`            | —                                                                                                 | 把切块还原成一张              |
| `canvas`            | —                    | `width/height`（64–16384）、`background`                                                          | 改画布（受策略控制）          |
| `prompt`            | `text`               | —                                                                                                 | 写全局提示词（受策略控制）    |

`width/height` 一律是**世界单位的目标尺寸**；只给一边时按原比例换算 scale。
一次调用最多编译出 **100 条命令**，`ops` 数组上限 **200**。

## 典型片段

```json
{
  "op": "place",
  "items": [{ "assetId": "…" }, { "assetId": "…" }],
  "gap": 16,
  "columns": 3
}
```

```json
{
  "op": "arrange",
  "ids": ["a", "b", "c"],
  "mode": "row",
  "gap": 20,
  "origin": { "x": 40, "y": 300 }
}
```

```json
{
  "op": "transform",
  "items": [
    { "id": "a", "width": 640 },
    { "id": "b", "x": 700, "y": 120, "rotation": 0 }
  ]
}
```

```json
{ "op": "split", "id": "page", "cutsX": [0.5], "cutsY": [0.33, 0.66], "gap": 8 }
```

## 编译后的命令长什么样

`dryRun: true` 的返回里有 `diff.changed[].fields`，可以据此确认究竟动了哪些字段。
底层命令集与 UI 完全一致（`asset-metadata/add/update/delete/duplicate/group/ungroup/reorder/place/align/entity/canvas/prompt/generation/rename/split/reassemble`），
所以 agent 看到的 diff、人审阅的 diff、真正执行的 diff 是同一份数据。

## HTTP 端点（本地回环，Bearer 鉴权）

| 方法 | 路径               | 说明                                                                  |
| ---- | ------------------ | --------------------------------------------------------------------- |
| GET  | `/v1/capabilities` | 能力自描述：ops、命令 schema、资产尺寸、layout 规则、policy、revision |
| GET  | `/v1/scene`        | 当前画布快照（对象、层级、crop、标签、素材）                          |
| POST | `/v1/execute`      | `{revision, summary, ops, dryRun?, snapshot?}`                        |
| POST | `/v1/snapshot`     | `{maxEdge}` → `{png, width, height, mime}`                            |
| GET  | `/v1/plans`        | 待审与历史计划                                                        |
| POST | `/v1/plans`        | 直接提交规范命令（低层，需自行保证结构）                              |
| GET  | `/v1/audit?limit=` | 执行审计（1–100）                                                     |

请求体上限 2MB；服务端超时 120s（快照可能数百 KB–数 MB）。Host 必须是 `127.0.0.1:<port>` 且不得带 `Origin` 头。

## 错误含义

| 现象                                          | 原因                   | 处理                                      |
| --------------------------------------------- | ---------------------- | ----------------------------------------- |
| `revision 已过期`                             | 画布被人或别的会话改过 | 重新 `canvas_scene`，用新 revision 重提交 |
| `编译后得到 N 条命令，超过 100 条上限`        | 单次 op 太多           | 拆成多批，用 `origin` 续排                |
| `arrange 要求这些对象同属一个父级`            | 跨组排版               | 先 `group` 或分别 `arrange`               |
| `Agent 不能修改生成配置` / `不能修改项目名称` | 闸门永久禁止           | 让用户在界面操作                          |
| `Agent 不能导入外部素材`                      | `add` 引用画布外资产   | 让用户先在界面导入                        |
| `pending: true`                               | 未开启直接执行         | 提示用户到面板确认计划                    |
| `资产 X 不在场景中`                           | assetId 拼错或已删除   | 重新读 scene 取正确 id                    |
