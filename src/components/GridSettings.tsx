import { Grid3X3, Magnet, Eye } from "lucide-react";
import { useStore } from "../core/store";
import { Dialog, NumberField } from "./Controls";
export default function GridSettings({ onClose }: { onClose: () => void }) {
  const w = useStore((s) => s.project.workspace),
    set = useStore.getState().workspace;
  return (
    <Dialog title="网格与吸附" onClose={onClose}>
      <div className="settings-content grid-settings">
        <label>
          <span>
            <Eye size={15} />
            显示网格
          </span>
          <input
            type="checkbox"
            aria-label="显示网格"
            checked={w.gridVisible}
            onChange={(e) => set({ gridVisible: e.target.checked })}
          />
        </label>
        <label>
          <span>
            <Grid3X3 size={15} />
            网格吸附
          </span>
          <input
            type="checkbox"
            aria-label="启用网格吸附"
            checked={w.gridSnap}
            onChange={(e) => set({ gridSnap: e.target.checked })}
          />
        </label>
        <NumberField
          label="网格间距 px"
          value={w.gridSize}
          min={4}
          max={512}
          onChange={(n) => set({ gridSize: Math.round(n) })}
        />
        <div className="grid-presets">
          {[8, 16, 32, 64, 128].map((n) => (
            <button
              key={n}
              className={n === w.gridSize ? "active" : ""}
              onClick={() => set({ gridSize: n })}
            >
              {n} px
            </button>
          ))}
        </div>
        <label>
          <span>
            <Magnet size={15} />
            对象边缘与中心吸附
          </span>
          <input
            type="checkbox"
            aria-label="启用对象吸附"
            checked={w.snap}
            onChange={(e) => set({ snap: e.target.checked })}
          />
        </label>
        <label>
          <span>三分参考线</span>
          <input
            type="checkbox"
            aria-label="显示三分参考线"
            checked={w.grid}
            onChange={(e) => set({ grid: e.target.checked })}
          />
        </label>
        <p className="hint">
          靠近格线 8
          个屏幕像素时吸附；同时启用对象吸附时取最近目标。蓝线表示网格，绿线表示对象。多选保持相对位置。
        </p>
        <p className="hint">
          按住 Alt
          临时自由拖动。网格固定在世界坐标原点，缩放时自动简化显示；吸附仍使用设定间距。网格不会出现在导出图片中。
        </p>
      </div>
    </Dialog>
  );
}
