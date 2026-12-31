import {z} from "zod";

// Index order follows TK Danbooru Tag Getter (12 original + 8 extended).
export const wdCategories=["画师","背景","人物对象","角色特征","角色五官","角色部位","身体细节","服饰","动作","角色表情","镜头","未归类","角色身份","作品版权","发色发型","亚人特征","审查遮挡","文字水印","质量元词","物件道具"] as const;
export const replaceCharacterOff=[0,3,4,12,13,14,15,16,17,18];
export const wdFilterSchema=z.object({
  off:z.array(z.number().int().min(0).max(19)).max(20),
  exclude:z.string().max(4000),
  append:z.string().max(4000)
});
export type WdFilter=z.infer<typeof wdFilterSchema>;
