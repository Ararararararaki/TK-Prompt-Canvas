# 官方参考与采用范围

2026-11-03 核验。以下为设计参考和 API 核对，不复制品牌界面。

- PureRef https://www.pureref.com/handbook/canvas/ 与 https://pureref.com/handbook/images/organize/：无限参考区、相机与对象操作分离、对齐。原旧 navigation.php 已失效，使用现行 handbook。
- Invoke https://invoke.ai/features/canvas/canvas-projects/ ：画布与图层持久保存；https://invoke-ai.github.io/InvokeAI-7/users-guide/canvas/introduction/ ：生成框和图层的分工。原 COMPOSITING 链接不可访问。
- Figma https://help.figma.com/hc/en-us/articles/360039956914-Adjust-alignment-rotation-position-and-dimensions ：属性检查器、共同选择、对齐及临时禁用吸附。快捷键按 Windows 本项目约定。
- Adobe https://helpx.adobe.com/pdf/cs6/photoshop_reference.pdf ：仅参考非破坏性编辑概念，不将旧版 API 当当前规范。
- Apple https://developer.apple.com/design/human-interface-guidelines/motion ：页面需要 JS，文本获取受限，不声称读取不可见细节；具体实现按 Motion 可访问性文档与实测。
- Konva https://konvajs.org/docs/react/Transformer.html ：Transformer 改 scale，本项目明确持久化 scale/skew；共同边界和吸附由编辑器实现。
- Motion https://motion.dev/docs/react-accessibility ：MotionConfig reducedMotion=user，并提供 Off/Subtle/Expressive。
- Electron https://www.electronjs.org/docs/latest/tutorial/security 与 https://www.electronjs.org/docs/latest/api/protocol ：隔离、sandbox、IPC sender 校验、注册 ID 协议。
- shadcn https://ui.shadcn.com/docs/components/resizable ：参考可聚焦、可键盘操作的分隔条；为匹配原生桌面面板使用小型自有实现，不引入额外 UI 框架。

0.1 初期曾推迟 MOSS；0.2 已核验并接入，采用范围见下方 pinned 记录。

网格补充参考：Konva https://konvajs.org/docs/sandbox/Objects_Snapping.html 的边缘/中心候选、最近距离和活动参考线；Figma 上述属性文档的独立吸附设置；Miro https://help.miro.com/hc/en-us/articles/4403634496402-Miro-for-mapping-diagramming 的网格与智能对齐交互。实现为自有纯函数：世界坐标网格、8px 屏幕磁吸半径、最近候选优先，等距时网格优先。不是复制外部网站代码。

组件选型补充：浏览 https://21st.dev/community/components ，采用适合高密度工具的布局思路；未引入营销页动效、背景着色器或未核验许可的社区代码。shadcn Resizable 现链接 https://ui.shadcn.com/docs/components/base/resizable 。

运行依赖核验：https://sharp.pixelplumbing.com/api-utility/#cache （Windows 文件句柄缓存已实测关闭）；https://sharp.pixelplumbing.com/install/#licensing 与已安装 @img/sharp-win32-x64/README.md （原生库许可）；https://www.electron.build/configuration/ 与 node_modules/app-builder-lib/scheme.json （electronDist / npmRebuild / signExecutable 字段）。

## 0.2 核验与采用

- OpenMOSS/MOSS-Image https://github.com/OpenMOSS/MOSS-Image/tree/1961ca3d111b828e65278656cde0c8f94484f4dd ：官方编译、target centered yxyx 与许可证；社区 TS https://github.com/moss-image-community/moss-image-layout-editor/tree/a67b5af7cfcae93fe54675f570af3aa4cd0c7784 ，Apache2，带声明复用小编译模块。
- ComfyUI https://github.com/comfyanonymous/ComfyUI ：以本机0.42.4实际 server.py / execution.py 和 object_info 为依据，校验 API prompt、history、queue、定向 interrupt；不在测试向真实主实例发送生成。https://docs.comfy.org/development/comfyui-server/comms_routes 为接口参考。
- 本机 Toolkit2.37.0 源码与实际 /anima 接口，只读研究，GPL3 不复制。LoRA 资源/组/图片协议见 reuse-review。
- Python3.12 https://docs.python.org/3.12/using/cmdline.html#cmdoption-I ：-I 排除用户 site 和 PYTHON 环境；实际内置 runtime 已验。https://onnxruntime.ai/docs/api/python/api_summary.html ：Provider 显式选择；本机仅验证 CPU。
- Electron manual redirect issue https://github.com/electron/electron/issues/43715 ：实际重定向失败后采用 net.request，受控域名/固定代理；非无界图片代理。
- OpenCode Go https://opencode.ai/v2/docs/console/go/ ：专用编码会话协议，本地 POST MissingSessionID 已确认，不伪造会话或自动切换连接。
- novelai_local_web https://github.com/YILING0013/novelai_local_web/tree/d557be6a501957e2962d4ad271102ca6eb91a30a ：只读研究作品树/快照/对比，根/前端 AGPL3 与后端 GPL3；未复制源码、未运行整套第三方应用。研究见 research/novelai-work-tree.md。
