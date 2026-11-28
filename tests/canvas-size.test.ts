import { expect, it } from "vitest";
import { resizedCanvas } from "../shared/canvas-size";
it("screen-space resize respects zoom, 16px output units and the untouched edge", () => {
  expect(
    resizedCanvas(
      { width: 1920, height: 1280 },
      { x: 32, y: 48 },
      0.5,
      "corner",
    ),
  ).toEqual({ width: 1984, height: 1376 });
  expect(
    resizedCanvas(
      { width: 1920, height: 1280 },
      { x: 31, y: 100 },
      0.5,
      "right",
    ),
  ).toEqual({ width: 1984, height: 1280 });
  expect(
    resizedCanvas(
      { width: 1920, height: 1280 },
      { x: 100, y: -33 },
      0.5,
      "bottom",
    ),
  ).toEqual({ width: 1920, height: 1216 });
});
it("clamps empty or excessive pointer sizes without negative output dimensions", () => {
  expect(
    resizedCanvas(
      { width: 1920, height: 1280 },
      { x: -10000, y: 100000 },
      0.25,
      "corner",
    ),
  ).toEqual({ width: 64, height: 16384 });
});
