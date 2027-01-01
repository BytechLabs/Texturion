import { describe, expect, it } from "vitest";

import { clamp, compose, matrix, posterShot, restingAngle, REVEAL_COMPLETE, rotatePoint, shot } from "./motion";

describe.each([false, true])("scroll composition, portrait = %s", (portrait) => {
  const width = portrait ? 390 : 1540;
  const height = portrait ? 844 : 900;
  const frame = {
    width,
    height,
    portrait,
    initial: { ...restingAngle(portrait), w: 420, cx: 0.49, cy: 0.45 },
  };
  const neutral = { x: 0, y: 0 };

  it("starts in the initial pose with the signup link visible", () => {
    expect(shot(frame, 0, neutral)).toEqual(frame.initial);
    const start = compose(frame, clamp(-1));
    expect(start["--iris"]).toMatch(/^circle\(0px/);
    expect(start["--bill"]).toBe("1");
    expect(start["--fan"]).toBe("0");
    expect(start["--story-opacity"]).toBe("0");
  });

  it("brings the lower grille to the centre of the reveal and releases pointer control", () => {
    for (const p of [0.35, 0.41, 0.56, 0.67]) {
      const pose = shot(frame, p, neutral);
      const [u, v, z] = rotatePoint(matrix(pose), 76.1, 0, 16.08);
      const focalScale = width / pose.w / (1 - z / 570);
      expect(pose.cx * width + focalScale * u).toBeCloseTo((portrait ? 0.5 : 0.624) * width);
      expect(pose.cy * height - focalScale * v).toBeCloseTo((portrait ? 0.44 : 0.5) * height);
      expect(shot(frame, p, { x: 1, y: -1 })).toEqual(pose);
      expect(posterShot(frame, p, { x: -1, y: 1 })).toBe(posterShot(frame, p, neutral));
    }
  });

  it("opens the phones together with the caption on a partial swipe", () => {
    const ready = compose(frame, REVEAL_COMPLETE);
    expect(Number(ready["--fan"])).toBeGreaterThan(0.7);
    expect(Number(compose(frame, 0.55)["--fan"])).toBeGreaterThan(0.35);
    expect(Number(compose(frame, 0.9)["--fan"])).toBeLessThan(1);
    const final = compose(frame, 1);
    // The CSS mask can be dropped once all four corners are inside it.
    const radius = Number(ready["--iris"].slice(7).split("px")[0]);
    expect(radius).toBeGreaterThan(
      Math.hypot(width * (portrait ? 0.5 : 0.624), height * (portrait ? 0.56 : 0.5)),
    );
    expect(ready["--read"]).toBe(final["--read"]);
    expect(ready["--story-opacity"]).toBe("1");
    expect(ready["--bill"]).toBe("0");
  });

  it("clears every corner and completely opens the fan before unpinning", () => {
    const end = compose(frame, clamp(3));
    const radius = Number(end["--iris"].slice(7).split("px")[0]);
    expect(radius).toBeGreaterThan(
      Math.hypot(width * (portrait ? 0.5 : 0.624), height * (portrait ? 0.56 : 0.5)),
    );
    expect(end["--fan"]).toBe("1");
    expect(end["--bill"]).toBe("0");
    expect(end["--story-opacity"]).toBe("1");
    expect(compose(frame, 0.98)["--fan"]).toEqual(end["--fan"]);
    expect(end["--step"]).toBe("0px");
  });

  it("preserves distances under rotation and never produces an invalid fallback transform", () => {
    for (let i = 0; i <= 100; i++) {
      const swing = { x: Math.sin(i), y: Math.cos(i) };
      const m = matrix(shot(frame, i / 100, swing));
      expect(Math.hypot(...rotatePoint(m, 4, 3, 0))).toBeCloseTo(5);
      expect(posterShot(frame, i / 100, swing)).not.toMatch(/NaN|Infinity/);
    }
  });
});
