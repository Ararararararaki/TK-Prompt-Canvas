# 物件与外部素材库

0.8 内置 1,281 张原始 PNG、27 类、6 包，内置入口为 `objects/catalog.json`。外部库格式保持下文不变。许可及逐图来源见 `objects/ATTRIBUTIONS.md`、`sources.lock.json`，仅浏览不会复制整库到托管目录。部分 Kenney 模型预览尺寸较小，未重绘或放大冒充高清。

左侧「物件」页能按名称、标签、描述和分类查找真实 PNG 物件。拖入画布或双击创建独立对象，继承 caption、类型、裁切和建议尺寸；MOSS 使用对象当前几何编译 bbox。右键可修改当前项目副本，原库保持只读。

普通文件夹仍由标签栏的文件夹图标递归导入，在「素材」页右键补充语义。透明图和白底图都可使用；白底不会自动被当作透明背景处理。物件库只需要图片，不要求 3D 模型。

## 外部清单

点击「物件」页库选择框右侧 `+`，选取 `library.tkassets.json`。清单和图片可存放在外部磁盘；只保存连接路径，不复制整个库或立即生成场景对象。清单上限 2MiB，合计最多 20,000 个条目，连接最多 30 个库。刷新按钮重新读取清单。外部路径离线时保留索引并显示读取信息。

```json
{
  "format": "tk-object-library/1",
  "id": "my-props",
  "name": "我的物件",
  "items": [
    {
      "id": "apple",
      "name": "红苹果",
      "file": "images/apple.png",
      "metadata": {
        "description": "a red apple with a green leaf",
        "tags": ["苹果", "水果", "apple"],
        "category": "食物",
        "layoutLabel": "object",
        "preferredSize": 160,
        "crop": [0, 0, 1, 1],
        "provenance": {
          "library": "我的物件",
          "source": "自制",
          "license": "自有素材",
          "author": "作者姓名"
        }
      }
    }
  ]
}
```

`file` 必须是清单目录内的相对图片路径，支持 PNG/JPEG/WebP/GIF/TIFF/AVIF/BMP；不接受网络 URL、盘符、`..` 或链接越界。`description` 必填；其它 metadata 字段可省略。`crop` 为归一化 `[x,y,width,height]`；`preferredSize` 是画布对象长边建议值，原图不改写。`layoutLabel` 可选 object / character / text / reference。素材模板的 bbox 不写在清单里，放置与变换后按当前对象计算。

内置 10 件 Kenney 家具和 6 件 Microsoft Fluent 物件均为原始 PNG；模板附中文名称、标签与经图像核对的英文描述。来源、摘要与原许可见 `objects/ATTRIBUTIONS.md` 和 `objects/starter`。内置图片按原字节进入本应用托管目录，更新应用不会令已放置物件依赖旧发布目录。

## 项目升级

项目 schema 为 v3。v1/v2 可只读打开，首次保存前自动生成逐字节校验的 `.before-v3-*.bak`。旧应用拒绝打开 v3，避免无声丢失素材语义。目录终止仅停止剩余任务，已导入图片、原图和检查点均保留；重启不会自动继续已终止任务。
