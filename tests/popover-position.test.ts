import { expect, it } from "vitest";
import { popoverPosition } from "../src/core/popover-position";

it("边缘浮层向有空间的一侧展开，完全留在屏幕内", () => {
  for (const height of [260, 720, 1080]) {
    for (const width of [360, 1280]) {
      for (const top of [10, height / 2, height - 38]) {
        const p = popoverPosition(
          { left: width - 70, right: width - 10, top, bottom: top + 28 },
          { width: 460, height: 360 },
          { width, height },
        );
        expect(p.left).toBeGreaterThanOrEqual(10);
        expect(p.top).toBeGreaterThanOrEqual(10);
        expect(p.left + p.width).toBeLessThanOrEqual(width - 10);
        expect(p.top + p.maxHeight).toBeLessThanOrEqual(height - 10);
        expect(p.maxHeight).toBeGreaterThan(0);
      }
    }
  }
});
