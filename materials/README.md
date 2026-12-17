# 分类素材 · 522 张提示词卡

[查看分类、标签和来源索引](safebooru-v1/catalog.json)。服装 166 张、背景 128 张、表情 106 张、动作 61 张、构图 36 张、光影 25 张。

插画来自 [Safebooru](https://safebooru.org/)，版权归各自作者。仓库和便携包不含插画文件。请先阅读[图源条款](https://safebooru.org/index.php?page=tos)，仅限符合条款的个人使用。条目 id 对应原帖编号，url 是参考图来源，sha256 用于校验。原帖被移除或内容变动时安装程序会跳过。标签来自站点，已按用途筛选，可能仍有误标。

## 下载到本机

1. 在 Windows 便携版中打开 resources/materials 目录。双击 install.cmd，阅读提示并输入 Y 开始下载。完整图库约 200 MB，需要本机 127.0.0.1:7890 提供 HTTP 代理。没有代理时不会切换为直连。
2. 只下载某类或自定义工作区时，可在此目录运行下方示例。源码版使用 Python 3.10+ 运行 install.py 即可。
3. 重启后打开拼图工作台底部「分类素材」。点击图片查看和修改标签，点加号按栏目加入。封面不作为模型输入。

    .\install.cmd --category 表情
    .\install.cmd --data "D:\TK_Prompt_Canvas_Data"

已下载的图片保存在数据目录的 library/safebooru-v1 下。再次运行会校验并跳过已有文件。请保留此目录，已使用的卡片需要从这里读取封面。
