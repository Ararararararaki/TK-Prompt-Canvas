import type { GraphRole } from "../../shared/prompt-graph";

export const roleLabels: Record<GraphRole, string> = {
  character: "人物",
  clothes: "服装",
  action: "动作",
  expression: "表情",
  background: "背景",
  composition: "构图",
  light: "光线",
  free: "完整提取",
  replacement: "换人物",
};
export const roleHelp: Record<GraphRole, string> = {
  free: "提取参考中看得清的人物、服装、动作、构图、背景和光线。填写本步要求可以缩小范围。",
  composition:
    "只提取画幅、机位、透视、人物位置与大小、姿势、视线和留白。人物只作为占位，不带脸、发型或服装。",
  replacement:
    "接入原图或构图提示词，再接入一个或多个人物来源。保留机位、姿势、服装、背景与光线，只替换对应人物的身份特征。可以用原图中的位置或衣着指定替换对象。",
  character: "只提取人物身份、脸、发型及眼睛等外貌特征。",
  clothes: "只提取服装、配饰、颜色、面料和剪裁。",
  action:"提取姿态、手部动作、人与物体或其他人的互动。",
  expression: "只提取眼神、眉眼、嘴部动作和情绪，不带角色身份、脸型或服装。",
  background: "只提取环境、物件及前中后景关系。",
  light: "只提取光源方向、光质、阴影和色调。",
};
