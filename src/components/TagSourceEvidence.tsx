import type { GraphInference } from "../../shared/prompt-graph";
import { tagKey } from "../../shared/wd14-result";

type Sources = NonNullable<GraphInference["wd14"]>;
type Entry = Sources[number];

function origin(source:Entry, tokenInfo?:string) {
  if(source.origin==="inference")return "WD14 实际反推";
  if(source.origin==="model-cache")return "WD14 模型缓存（未重新反推）";
  if(source.origin==="imported")return "已导入标签（未运行 WD14）";
  if(source.origin==="saved")return "已存标签（未运行 WD14）";
  if(tokenInfo?.includes("未调用模型")||tokenInfo?.includes("复用已存标签"))return "已存标签（历史记录，未运行 WD14）";
  return source.cached?"历史缓存标签（来源未记录）":"历史标签（来源未记录）";
}
export function TagSourceEvidence({sources,tokenInfo,displayName,compact=false}:{sources:Sources;tokenInfo?:string;displayName?:(entry:Entry,index:number)=>string;compact?:boolean}) {
  if(!sources.length)return null;
  const labels=new Set(sources.map(s=>origin(s,tokenInfo)));
  const title=labels.size===1?[...labels][0]:"初始标签 · 来源明细";
  return <details className="graph-wd-evidence" style={compact?{maxHeight:148,overflow:"auto",flexShrink:0}:undefined}>
    <summary style={{cursor:"pointer"}}>{title}</summary>
    {sources.map((source,index)=>{
      const tags=[...new Map(source.characters.concat(source.tags).map(t=>[tagKey(t),t])).values()];
      return <div key={index} style={{lineHeight:1.55,overflowWrap:"anywhere"}}>
        <small><strong>{source.sourceName??displayName?.(source,index)??"来源图 "+(index+1)}</strong> · {origin(source,tokenInfo)}</small>
        <div>{tags.join(", ")||"该来源没有标签"}</div>
      </div>;
    })}
  </details>;
}
