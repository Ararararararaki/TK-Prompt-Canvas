import { useStore } from "../core/store";
import { worldMatrix } from "../../shared/scene/geometry";
import { regionGeometry, regionVisible } from "../../shared/scene/regions";

/** Live scene thumbnail: proxies, crops and world transforms. */
export default function ResultCanvasMap() {
  const p = useStore((s) => s.project),
    selection = useStore((s) => s.selection);
  const pick = (id: string) => useStore.getState().select([id]);
  const visible = (id: string): boolean => {
    const n = p.nodes.find((v) => v.id === id);
    return (
      !!n && n.visible && n.opacity > 0 && (!n.parentId || visible(n.parentId))
    );
  };
  const images = p.nodes.filter((n) => n.kind !== "group" && visible(n.id));
  return (
    <section className="result-map" aria-label="画布结果缩略图">
      <svg
        viewBox={`0 0 ${p.canvas.width} ${p.canvas.height}`}
        role="group"
        aria-label="点击缩略图选择反推结果"
      >
        <rect
          width={p.canvas.width}
          height={p.canvas.height}
          fill={p.canvas.background}
        />
        {images.map((n) => {
          const a = p.assets.find((a) => a.id === n.sourceAssetId);
          return (
            <g
              key={n.id}
              transform={`matrix(${worldMatrix(p, n).join(" ")})`}
              opacity={n.opacity}
              data-result-node={n.id}
              role="button"
              tabIndex={0}
              aria-label={`查看结果 ${n.name}`}
              onClick={() => pick(n.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  pick(n.id);
                }
              }}
            >
              {a ? (
                <svg
                  width={n.width}
                  height={n.height}
                  viewBox={`${n.crop[0] * a.width} ${n.crop[1] * a.height} ${n.crop[2] * a.width} ${n.crop[3] * a.height}`}
                  preserveAspectRatio="none"
                >
                  <image
                    href={`tkasset://image/${a.id}`}
                    width={a.width}
                    height={a.height}
                    preserveAspectRatio="none"
                  />
                </svg>
              ) : (
                <>
                  <rect width={n.width} height={n.height} fill="#8dbbae25" />
                  <text x={10} y={28} fontSize={24} fill="#547f70">
                    {n.name}
                  </text>
                </>
              )}
              <rect
                width={n.width}
                height={n.height}
                fill="transparent"
                stroke={selection.includes(n.id) ? "#e6c98b" : "#7777"}
                strokeWidth={selection.includes(n.id) ? 3 : 1}
                vectorEffect="non-scaling-stroke"
              />
            </g>
          );
        })}
        {p.regions
          .filter((r) => regionVisible(p, r, false, false))
          .sort((a, b) => b.crop[2] * b.crop[3] - a.crop[2] * a.crop[3])
          .map((r) => {
            const g = regionGeometry(p, r);
            if (!g) return null;
            return (
              <rect
                key={r.id}
                transform={`matrix(${g.matrix.join(" ")})`}
                width={g.local.width}
                height={g.local.height}
                fill={selection.includes(r.id) ? "#e6c98b22" : "transparent"}
                stroke={selection.includes(r.id) ? "#e6c98b" : "#82c6bc"}
                strokeWidth={selection.includes(r.id) ? 3 : 1}
                vectorEffect="non-scaling-stroke"
                data-result-node={r.id}
                role="button"
                tabIndex={0}
                aria-label={`查看结果 ${r.name}`}
                onClick={() => pick(r.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    pick(r.id);
                  }
                }}
              />
            );
          })}
      </svg>
      <div className="result-image-strip">
        {images.map((n) => (
          <button
            key={n.id}
            className={selection.includes(n.id) ? "active" : ""}
            title={n.name}
            aria-label={`图片结果 ${n.name}`}
            onClick={() => pick(n.id)}
          >
            {n.sourceAssetId ? (
              <img
                src={`tkasset://image/${n.sourceAssetId}`}
                draggable={false}
              />
            ) : (
              <small className="creation-result-thumb">{n.name}</small>
            )}
            <span>
              {n.analysis?.wd14 ? "WD" : "·"}
              {n.description ? " ✓" : ""}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
