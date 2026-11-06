// The gorilla from the logo, in the five pieces its white gaps already cut it into,
// and the walk that moves them: the loading mark in the admin and the app.
// Traced from apps/mobile/assets/images/icon.png; units are that icon's pixels.

export type GorillaPiece = 'leg' | 'arm' | 'hip' | 'chest' | 'head';

/** Back to front: the far leg and arm pass behind the near ones. */
export const GORILLA_PIECES: readonly GorillaPiece[] = ['leg', 'arm', 'hip', 'chest', 'head'];

export const GORILLA_PATHS: Record<GorillaPiece, string> = {
  leg: 'M24.5 209.5 23.5 210 20.5 221.5 19.5 232 17 238.5 16 249 13.5 256.5 12.5 269 9.5 279 8.5 293 6 302.5 4.5 320.5 2 332 0.5 351 2.5 352.5 82.5 352.5 83 350.5 73 340 72 334.5 70 332 69 328 69 314.5 72 309 73 305 83 295 83.5 293.5 77 286 76 283 69.5 275 68 271 62 264 56.5 254.5 54 252.5 49 243.5 46 241 46 239.5 42 234.5 41.5 232.5 39 230.5 34 221.5 31 219 26.5 210Z',
  arm: 'M354.5 148.5 353.5 149.5 353.5 154.5 350.5 161 349.5 169.5 346.5 176.5 345.5 184 343.5 188 342 198 339.5 203 338 213 335.5 218 334.5 226 331.5 233 330.5 241 328 246 326.5 256.5 323.5 263.5 323.5 277 326.5 289.5 327.5 304 330.5 315.5 331 323 328 327 326.5 332.5 324 335 322.5 340 319.5 343.5 319.5 347.5 321 348.5 329 349 341.5 352 363 352.5 373 351.5 378.5 349 384 348 390 344 394 340 396 333 396 323.5 394.5 304.5 391.5 290 390 272.5 387.5 264 387 254 384 242 383 229.5 380 219.5 379 210.5 376 204.5 375.5 198.5 372 190.5 371 184.5 369 182.5 367.5 176.5 365 173.5 364 167.5 361 163 360 157 357.5 153 357 149.5Z',
  hip: 'M201 93.5 199.5 93.5 190 102.5 186.5 104 185 106 180.5 107.5 178 110 172.5 111.5 170 113.5 160.5 115.5 156.5 117.5 145 118.5 103.5 118.5 94 121.5 86.5 122.5 82 125.5 77.5 126.5 64.5 134.5 55.5 141.5 47.5 149.5 42.5 158 40 160.5 38 166 36 168 35 173.5 32 178.5 30.5 186.5 32.5 193 35.5 195.5 39.5 203 46.5 211.5 47.5 215 50.5 217.5 51 219.5 61.5 233.5 66 241.5 68.5 243.5 70.5 248 73 250.5 74.5 254 76.5 255.5 82 265 84.5 267 89.5 276 92 278 96.5 286 99.5 289 99.5 302.5 96 343.5 96 351.5 97.5 352.5 169 352.5 171 351 170.5 342.5 168 338 167 333.5 163 327.5 156 320 155.5 316.5 153 313 152 308.5 152.5 295.5 155 291.5 157 285.5 168.5 273 171 272 173 269.5 175 269 178.5 266 182.5 265 186.5 262 192.5 260.5 196 258 203 256 207 252 209 246 209.5 240.5 212 235.5 213 228 216 219.5 217 206 219.5 195 219.5 171 217 160.5 216 149 213 142.5 212 136 209 130.5 208.5 126 205.5 121 205 115 202 106 202 95Z',
  chest: 'M281.5 54 270.5 53.5 262.5 54.5 255.5 57.5 251.5 58 248 60.5 244 61.5 224.5 73.5 221.5 76.5 218.5 85 218.5 104.5 221 111.5 221.5 117 224.5 122.5 225.5 128.5 228.5 133 229.5 140.5 232 145.5 236 171.5 236 194.5 232.5 215.5 232.5 220.5 229.5 229 228.5 238 225.5 244 224.5 251.5 221.5 259.5 221 267.5 218.5 276.5 217.5 287.5 218 310 221 326.5 221.5 335.5 224.5 344.5 225 350.5 227.5 352.5 294.5 352.5 296 351.5 297 326 299 312 300 284.5 303 278.5 305 268 307 265 308 257.5 311 250.5 312 242.5 315 235.5 316 227.5 318.5 222.5 319 216 322 209 323 201 326 194 327 185.5 330 179.5 331 170.5 333.5 165.5 335 156 337 152.5 338 148 338 144.5 341 138 342 129.5 344 126 344 123.5 338 114.5 337.5 112 334.5 109 330 100.5 327 97.5 318.5 85 303.5 69.5 288 57.5Z',
  head: 'M366 0.5 366.5 2 364.5 3.5 357.5 4.5 353.5 7.5 350.5 8.5 342.5 16.5 338.5 22.5 330 32 317.5 42 313.5 43.5 311.5 45.5 306 46.5 305 47.5 305 51 309 53 315 58 326.5 69.5 338.5 84.5 339.5 87 342 89 343.5 93 345.5 94.5 346.5 97.5 349.5 100.5 351 105 353.5 107 354.5 110.5 357.5 114 358.5 117.5 361.5 121.5 362 124.5 364.5 127 365.5 131.5 369 136.5 369.5 140 372.5 144.5 373.5 149.5 376.5 154 377 159 379.5 162.5 380.5 166 385 170 387.5 170.5 392 173.5 403 176 413.5 176 426.5 173 439.5 166 447 159.5 459 146 459.5 143 459 126 458 124 452 118.5 448.5 117 447 112.5 448 109.5 448 104 439.5 98.5 433.5 93 429 87 429 83 430.5 81 439 79 442.5 74 444 69.5 443.5 62.5 440 57.5 430.5 49.5 426 44 421.5 34.5 420 21.5 417 15 412 9.5 404 4.5 395 2.5 394.5 1 396 0.5Z',
};

/** Room for the stride and the bob around the 460×353 figure. */
export const GORILLA_VIEWBOX = { x: -24, y: -10, width: 508, height: 368 } as const;

/**
 * The walk: arms and legs swing in diagonal pairs (far arm with near leg, near arm
 * with far leg), each foot pushing back on the ground for half the stride and
 * lifting a little as it swings forward. The near arm and leg bend from a joint
 * (`joint`, a y): above it the piece stays put.
 */
export interface GorillaLimb {
  /** Where the swing pivots, in viewBox units. */
  origin: readonly [number, number];
  /** How far the foot swings each way, as a skew in degrees. */
  swing: number;
  /** Vertical scale at the top of the forward swing: the foot lifts. */
  lift: number;
  /** Fraction of the stride this limb runs ahead. */
  phase: number;
  joint?: number;
}

export const GORILLA_GAIT = {
  /** One full stride, ms. */
  period: 1100,
  /** How far the body rises, viewBox units, twice per stride. */
  bob: 5,
  head: { origin: [340, 130] as const, tilt: 1.2 },
  limbs: {
    arm: { origin: [350, 150], swing: 9, lift: 0.92, phase: 0 },
    hip: { origin: [150, 215], swing: 8, lift: 0.965, phase: 0, joint: 228 },
    leg: { origin: [40, 212], swing: 9, lift: 0.9, phase: 0.5 },
    chest: { origin: [280, 170], swing: 6.5, lift: 0.97, phase: 0.5, joint: 175 },
  } satisfies Record<Exclude<GorillaPiece, 'head'>, GorillaLimb>,
} as const;

// --- Poses, for runtimes that animate frame by frame (the app) -----------------
// The admin plays the same stride as CSS keyframes (gorilla-loader.css). Functions
// carry 'worklet' so Reanimated can run them on the UI thread.

/** A CSS cubic-bezier(x1, y1, x2, y2) easing. */
function bezier(x1: number, y1: number, x2: number, y2: number, x: number): number {
  'worklet';
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  let t = x;
  for (let i = 0; i < 6; i++) {
    const err = ((ax * t + bx) * t + cx) * t - x;
    const slope = (3 * ax * t + 2 * bx) * t + cx;
    if (Math.abs(err) < 1e-4 || slope === 0) break;
    t -= err / slope;
  }
  return ((ay * t + by) * t + cy) * t;
}

/** A limb `t` of the way (0–1) through the stride: its skew (degrees) and vertical scale. */
export function limbPose(limb: GorillaLimb, t: number): { skew: number; scaleY: number } {
  'worklet';
  const p = (((t + limb.phase) % 1) + 1) % 1;
  if (p < 0.5) {
    // On the ground: the foot pushes back.
    const e = bezier(0.35, 0, 0.65, 1, p / 0.5);
    return { skew: limb.swing * (1 - 2 * e), scaleY: 1 };
  }
  // In the air: lifts as it swings forward, lands at the front.
  const q = p < 0.75 ? (p - 0.5) / 0.25 : (p - 0.75) / 0.25;
  const e = bezier(0.4, 0, 0.6, 1, q);
  return p < 0.75
    ? { skew: -limb.swing * (1 - e), scaleY: 1 + (limb.lift - 1) * e }
    : { skew: limb.swing * e, scaleY: limb.lift + (1 - limb.lift) * e };
}

/** The body's rise (viewBox units, up is negative) and the head's tilt (degrees). */
export function bodyPose(t: number): { rise: number; tilt: number } {
  'worklet';
  const h = (t * 2) % 1;
  const up = h < 0.45 ? bezier(0.3, 0, 0.7, 1, h / 0.45) : 1 - bezier(0.3, 0, 0.7, 1, (h - 0.45) / 0.55);
  const nod = h < 0.5 ? bezier(0.42, 0, 0.58, 1, h / 0.5) : 1 - bezier(0.42, 0, 0.58, 1, (h - 0.5) / 0.5);
  return { rise: -GORILLA_GAIT.bob * up, tilt: GORILLA_GAIT.head.tilt * nod };
}
