export type Angle = { x: number; y: number; z: number };
export type Pose = Angle & { cx: number; cy: number; w: number };

// The coiled cable, live renderer and offline poster all share this pose.
export function restingAngle(portrait: boolean): Angle {
  return portrait ? { x: 33, y: -24, z: -128 } : { x: 32, y: -32, z: -63 };
}

export function matrix({ x, y, z }: Angle) {
  const rad = Math.PI / 180;
  const [a, b, c] = [x * rad, y * rad, z * rad];
  const [sx, sy, sz] = [Math.sin(a), Math.sin(b), Math.sin(c)];
  const [cx, cy, cz] = [Math.cos(a), Math.cos(b), Math.cos(c)];
  return [
    cy * cz,
    cy * sz,
    -sy,
    sx * sy * cz - cx * sz,
    sx * sy * sz + cx * cz,
    sx * cy,
    cx * sy * cz + sx * sz,
    cx * sy * sz - sx * cz,
    cx * cy,
  ];
}

export function rotatePoint(m: number[], x: number, y: number, z: number) {
  return [m[0] * x + m[3] * y + m[6] * z, m[1] * x + m[4] * y + m[7] * z, m[2] * x + m[5] * y + m[8] * z];
}
export const clamp = (n: number) => Math.min(1, Math.max(0, n));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (p: number, start: number, end: number) => {
  const s = clamp((p - start) / (end - start));
  return s * s * (3 - 2 * s);
};

export type Frame = { width: number; height: number; initial: Pose; portrait: boolean };
export type Swing = { x: number; y: number };

export function shot(frame: Frame, p: number, swing: Swing) {
  const { width, height, initial, portrait } = frame;
  const centerX = portrait ? 0.5 : 0.624;
  const centerY = portrait ? 0.44 : 0.5;
  const focus = ease(p, 0, 0.35);
  const turn = ease(p, 0.01, 0.365);
  const dolly = ease(p, 0, 0.625);
  const sway = 1 - focus;
  const lens = {
    x: initial.x * (1 - turn) + swing.y * 12 * sway,
    y: mix(initial.y, 19.48, turn) + swing.x * 8 * sway,
    z: mix(initial.z, portrait ? -104 : -91, dolly) + swing.x * 3.6 * sway,
    w: mix(initial.w, portrait ? 54 : 61, dolly),
  };
  // Pin the circular wipe to the lower grille as the camera approaches.
  const [x, y, z] = rotatePoint(matrix(lens), 76.1, 0, 16.08);
  const k = 1 / (1 - z / 570) / lens.w;
  const cx = mix(initial.cx, centerX - x * k, focus);
  const cy = mix(initial.cy, centerY + (y * k * width) / height, focus);
  return { ...lens, cx, cy };
}

// The same shot with a compositor-only push-in for slow devices and
// browsers without 3D. Origin at the optical centre of the poster.
export function posterShot(frame: Frame, p: number, swing: Swing) {
  const { initial: v, portrait, width, height } = frame;
  const [x, y, z] = rotatePoint(matrix(v), 76.1, 0, 16.08);
  const scale = 1 + ease(p, 0, 0.602) * (portrait ? 2.46 : 3.8);
  const approach = ease(p, 0, 0.35);
  const yaw = (portrait ? 17 : -14) * approach + 3.8 * swing.x * (1 - approach);
  const lens = (width * scale) / v.w / (1 - z / 570);
  const [u, w] = rotatePoint(matrix({ x: 0, y: 0, z: -yaw }), x, y, 0);
  const dx = ((portrait ? 0.5 : 0.624) - v.cx) * width - u * lens;
  const dy = ((portrait ? 0.44 : 0.5) - v.cy) * height + w * lens;
  return `translate3d(${dx * approach}px,${dy * approach + (1 - approach) * swing.y * 5}px,0) rotate(${yaw}deg) scale(${scale})`;
}

// The iris covers every corner at this point, so the canvas and mask can rest.
export const REVEAL_COMPLETE = 0.62;

// Drive the typography, iris and three devices from one normalised
// scroll position. Motion finishes before the next section moves.
export function compose({ width, height, portrait }: Frame, p: number) {
  const exit = ease(p, 0.025, 0.612);
  const away = ease(p, 0.025, 0.273);
  const rise = ease(p, 0.33, 0.61);
  const radius =
    ease(p, 0.308, 0.64) *
    Math.hypot(width * (portrait ? 0.5 : 0.624), height * (portrait ? 0.56 : 0.5)) *
    1.014;
  const entry = 1 - ease(p, 0.27, 0.716);
  const twist = 1 - ease(p, 0.36, 0.72);
  // Open all three phones on a short swipe and let their edges keep
  // drifting apart through the last part of the scroll.
  const fan = 0.84 * ease(p, 0.42, 0.68) + 0.16 * ease(p, 0.605, 0.97);
  const word = (sign: number) =>
    `translate3d(${sign * exit * (portrait ? 67 : 52)}vw,${-exit * (portrait ? -sign * 16 : 17)}svh,0) scale(${1 + 0.32 * exit})`;
  return {
    "--step": `${height * (1 - p)}px`,
    "--first-word": word(-1),
    "--last-word": word(1),
    "--bill": String(1 - away),
    "--exit-bill": `translateY(${away * 14}svh)`,
    "--iris": `circle(${radius}px at ${portrait ? "50% 44%" : "62.4% 50%"})`,
    "--story-opacity": String(ease(p, portrait ? 0.46 : 0.438, REVEAL_COMPLETE)),
    "--read": portrait ? `translateY(${(rise - 1) * 11}svh)` : `translateX(${(rise - 1) * 20}vw)`,
    "--lift": `translate3d(${portrait ? 0 : -24 * twist}%,${portrait ? -8 * entry : 0}%,0) rotateZ(${twist * (portrait ? -38 : 25)}deg) rotateY(${-23 * twist}deg) scale(${1 - 0.7 * entry})`,
    "--fan": String(fan),
  };
}
