import {useId,useRef} from "react";
import {ListFilter} from "lucide-react";
import {wdCategories,replaceCharacterOff,type WdFilter} from "../../shared/wd-filter";
import "./wd-filter.css";

export default function WdFilterEditor({value,change}:{value?:WdFilter;change:(v?:WdFilter)=>void}){
  const id=useId(), panel=useRef<HTMLDivElement>(null);
  const current=value??{off:[],exclude:"",append:""};
  function patch(delta:Partial<WdFilter>){
    const v={...current,...delta};
    change(v.off.length||v.exclude||v.append?v:undefined);
  }
  return <>
    <button type="button" className="graph-button wd-toggle" aria-label="WD14 过滤" aria-pressed={!!value}
      popoverTarget={id} onClick={e=>{
        const rect=e.currentTarget.getBoundingClientRect(), el=panel.current;
        if(el){el.style.left=Math.max(8,Math.min(rect.left,window.innerWidth-348))+"px";
          el.style.top=Math.max(8,Math.min(rect.bottom+5,window.innerHeight-506))+"px";}
      }}><ListFilter size={14}/>过滤{value?" · 已启用":""}</button>
    <div ref={panel} id={id} popover="auto" className="wd-filter" aria-label="WD14 主图过滤" onPointerDown={e=>e.stopPropagation()}>
      <header><strong>主图保留项</strong>
        <button type="button" onClick={()=>patch({off:replaceCharacterOff})}>换人</button>
        <button type="button" onClick={()=>patch({off:[]})}>全选</button>
        <button type="button" onClick={()=>change(undefined)}>重置</button>
      </header>
      <div>{wdCategories.map((name,i)=><label key={name}>
        <input type="checkbox" checked={!current.off.includes(i)}
          onChange={e=>patch({off:e.target.checked?current.off.filter(n=>n!==i):[...current.off,i]})}/>{name}
      </label>)}</div>
      <label>排除词<input value={current.exclude} maxLength={4000} placeholder="精确标签，用逗号分隔" onChange={e=>patch({exclude:e.target.value})}/></label>
      <label>默认追加词<textarea rows={2} value={current.append} maxLength={4000} placeholder="新角色名、发色、瞳色等" onChange={e=>patch({append:e.target.value})}/></label>
      <footer>仅处理主图反推，保留手动词和素材卡。<button type="button" onClick={()=>panel.current?.hidePopover()}>完成</button></footer>
    </div>
  </>;
}
