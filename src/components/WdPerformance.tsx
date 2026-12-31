import type { AiConfig } from "../../shared/ai";

export function WdPerformance({config,change}:{config:AiConfig;change:(patch:Partial<AiConfig>)=>void}){
  return <>
    <label className="graph-prompt-toggle">
      <input type="checkbox" checked={config.wdReuseScores}
        onChange={e=>change({wdReuseScores:e.currentTarget.checked})}/>
      复用 WD14 分数
    </label>
    <label>闲置后释放模型
      <select value={config.wdIdleSeconds} onChange={e=>change({wdIdleSeconds:Number(e.currentTarget.value) as AiConfig["wdIdleSeconds"]})}>
        <option value={30}>30 秒</option>
        <option value={120}>2 分钟</option>
        <option value={600}>10 分钟</option>
      </select>
    </label>
    <small>同图、同裁剪和模型可直接重筛阈值。关闭复用后每次实跑。保留模型越久，连续换图越快，占用显存也越久。</small>
  </>;
}
