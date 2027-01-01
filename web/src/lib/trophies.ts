// The night of /hackathon: three cups of gold, silver and bronze on a podium before a sun of blood. What there is to win
// stands on the stone, blood drips into the cups and runs over their rims, and the crowd below cheers.

import { PRIZES } from "./hackathon";
import { letter } from "./letters";
import type { Box, Place, Show } from "./panorama";
import { type Field, mix, noise, SPILL } from "./pixels";
import { hills } from "./scenery";

/** Each metal has five inks of its own, from the shade to the glint. */
const METALS = [
  ["#5c2807", "#a8570c", "#e59a1d", "#ffd35a", "#fff7d6"],
  ["#37323f", "#736e80", "#acaebc", "#dde1ea", "#ffffff"],
  ["#43160a", "#85371a", "#c2642f", "#ee9d61", "#ffe0bf"],
];
const FIRST = 200;

/** The steps of the podium for a picture of size 1: their middle, half their width, and how high they are. */
const STEPS = [
  { at: 0, half: 25, high: 34 },
  { at: -46, half: 21, high: 25 },
  { at: 46, half: 21, high: 18 },
];
/** A cup from its rim to its foot: the row, and half its width there. */
const SHAPE = [[0, 12], [2, 11], [6, 11], [8, 10], [10, 8.6], [12, 6], [13, 3.6], [14, 2], [16, 2], [17, 3], [18, 2], [20, 2], [21, 4], [22, 7], [23, 9], [25, 9]];
const CUP = 25;
/** All of it is so wide and so high. */
const WHOLE = { wide: 146, high: 74 };
/** How large the cups are beside the first one. */
const SIZES = [1.16, 0.98, 0.86];
/** Blood that runs over a rim: where, and how far it gets. */
const RUNS = [[-0.58, 8], [0.08, 4], [0.6, 11]];
/** Seconds from one drop to the next, and pixels a second that it falls faster, every second. */
const EVERY = [2.3, 3.4, 4.3];
const GRAVITY = 210;
const RAYS = 11;
const TURN = Math.PI * 2;

const bell = (x: number, wide: number) => Math.exp(-((x / wide) ** 2));
const soft = (t: number) => Math.min(Math.max(t, 0), 1);
const metal = (kind: number, shade: number, x: number, y: number) => FIRST + kind * 5 + Math.min(mix(shade, x, y, 0.8), 4);

function halfAt(row: number): number {
  const next = SHAPE.findIndex(([at]) => at >= row);
  if (next <= 0) return SHAPE[0][1];
  const [[from, a], [to, b]] = [SHAPE[next - 1], SHAPE[next]];
  return a + ((b - a) * (row - from)) / (to - from);
}

type Cup = { x: number; top: number; foot: number; size: number };
type Ray = { i: number; x: number; y: number; far: number; angle: number; sky: number };
type Head = { x: number; y: number; phase: number; arms: boolean };

export class Trophies implements Show {
  glow = 4.4;
  stale = false;
  private cups: Cup[] = [];
  private sun: Ray[] = [];
  private heads: Head[] = [];
  private size = 1;

  constructor() {
    METALS.forEach((inks, kind) =>
      inks.forEach((ink, i) => {
        const [r, g, b] = [1, 3, 5].map((at) => parseInt(ink.slice(at, at + 2), 16));
        SPILL[FIRST + kind * 5 + i] = 0xff000000 | (b << 16) | (g << 8) | r;
      }),
    );
  }

  build(still: Field, { words, room, phone }: Place) {
    const { width, height } = still;
    const [wide, high] = [room.right - room.left, room.bottom - room.top];
    const size = (this.size = Math.min(wide / WHOLE.wide, high / WHOLE.high, 1.5));
    const x = Math.round((room.left + room.right) / 2);
    const foot = Math.min(height - 9, room.bottom + 2);
    const before = still.at.slice();
    hills(still, foot - 10, 12, 61, 2, 5);
    this.cups = STEPS.map((step, kind) => {
      const middle = x + Math.round(step.at * size);
      const top = foot - Math.round(step.high * size);
      this.step(still, middle, Math.round(step.half * size), top, foot + 6, PRIZES[kind]);
      return { x: middle, top: top - Math.round(CUP * size * SIZES[kind]), foot: top, size: size * SIZES[kind] };
    });
    this.shine(before, still, words, phone);
    this.heads = Array.from({ length: Math.ceil(width / 9) + 1 }, (_, k) => ({ x: k * 9 + Math.round(noise(k * 3 + 800) * 5) - 2, y: height - 5 - Math.round(noise(k * 3 + 801) * 3), phase: noise(k * 3 + 802) * TURN, arms: noise(k * 5 + 803) > 0.6 }));
  }

  /** Where the sky is seen, and how the sun behind the first cup shines there. Behind the words it does not. */
  private shine(before: Uint8Array, still: Field, words: Box, phone: boolean) {
    const [{ x, top, size }] = this.cups;
    const [middle, reach] = [top + Math.round(9 * size), 96 * this.size];
    this.sun = [];
    for (let y = Math.max(Math.floor(middle - reach), 5); y < Math.min(middle + reach, still.height); y++) {
      for (let at = Math.max(Math.floor(x - reach), 0); at < Math.min(x + reach, still.width); at++) {
        const i = y * still.width + at;
        const far = Math.hypot(at - x, y - middle);
        if (far > reach || still.at[i] !== before[i]) continue;
        const quiet = at < words.right + 8 || phone ? soft((y - words.bottom) / 16) : 1;
        if (quiet) this.sun.push({ i, x: at, y, far: (Math.exp(-far / (38 * this.size)) * 6.4 + Math.exp(-far / (9 * this.size)) * 2) * quiet, angle: Math.atan2(y - middle, at - x) + TURN, sky: 0.15 + this.glow * (y / still.height) ** 2.3 });
      }
    }
  }

  /** One step: a slab on top, stones under it, and the prize. */
  private step(still: Field, x: number, half: number, top: number, foot: number, prize: string) {
    for (let y = top + 3; y < foot; y++) {
      for (let i = -half; i <= half; i++) {
        const course = Math.floor((y - top - 3) / 9);
        const seam = (y - top - 3) % 9 === 8 || (i + half + (course % 2) * 9) % 18 === 17;
        const shade = 5.4 - ((y - top) / (foot - top)) * 2.2 - (i / half) * 0.9 - (seam ? 1.9 : 0) + (noise(y * 311 + i * 17) > 0.93 ? 1 : 0);
        still.dot(x + i, y, mix(Math.abs(i) === half ? 1 : shade, x + i, y, 0.6));
      }
    }
    for (let i = -half - 2; i <= half + 2; i++) [11, 8, 4].forEach((ink, j) => still.dot(x + i, top + j, Math.abs(i) > half + 1 ? 3 : ink));
    const signs = [...prize].map((char) => letter(char)!);
    const wide = signs.reduce((sum, sign) => sum + sign.wide, -1);
    const line = top + 3 + Math.round((Math.min(foot - 9, still.height) - top - 3) / 2) + 5;
    for (const [dx, dy, ink] of [[1, 1, 1], [0, 0, 13]]) {
      let at = x - Math.floor(wide / 2) + dx;
      for (const sign of signs) {
        for (const [sx, sy] of sign.dots) still.dot(at + sx, line + sy + dy, ink);
        at += sign.wide;
      }
    }
  }

  paint(field: Field, seconds: number) {
    for (const { i, x, y, far, angle, sky } of this.sun) {
      const ray = (((angle + seconds * 0.11) * RAYS) / TURN) % 1;
      field.at[i] = mix(sky + far * (ray < 0.5 ? 1 : 0.36), x, y, 0.9);
    }
    this.embers(field, seconds);
    this.cups.forEach((cup, kind) => this.cup(field, cup, kind, seconds));
    this.crowd(field, seconds);
  }

  /** Sparks that rise before the sun. */
  private embers(field: Field, seconds: number) {
    const [{ x, foot }] = this.cups;
    for (let k = 0; k < 30; k++) {
      const [pace, high] = [7 + noise(k * 5 + 60) * 12, 88 * this.size];
      const up = (seconds * pace + noise(k * 5 + 61) * high) % high;
      const at = x + (noise(k * 5 + 62) - 0.5) * 150 * this.size + Math.sin(seconds * 0.9 + k) * 3;
      if (up / high < 0.5 + noise(k * 5 + 63) * 0.5) field.dot(Math.round(at), Math.round(foot + 14 - up), up / high < 0.4 ? 10 : 8);
    }
  }

  private cup(field: Field, { x, top, foot, size }: Cup, kind: number, seconds: number) {
    const high = foot - top;
    const sweep = ((seconds * 34 + kind * 46) % 190) - 30;
    const shine = (i: number, j: number) => (Math.abs(i + j * 0.6 - sweep) < 2 ? 1.5 : 0);
    // The handles.
    const [rx, ry, cy] = [6.8 * size, 5.4 * size, top + 6.4 * size];
    for (const side of [-1, 1]) {
      for (let dy = -Math.ceil(ry); dy <= ry; dy++) {
        for (let dx = 0; dx <= Math.ceil(rx); dx++) {
          const [out, inside] = [(dx / rx) ** 2 + (dy / ry) ** 2, (dx / (rx - 2)) ** 2 + (dy / (ry - 2)) ** 2];
          const [i, j] = [side * (Math.round(10.4 * size) + dx), Math.round(cy - top) + dy];
          if (out <= 1.04 && inside > 1) field.dot(x + i, top + j, metal(kind, 2.2 - dy / ry - side * 0.7 + shine(i, j), x + i, top + j));
        }
      }
    }
    for (let j = 0; j < high; j++) {
      const half = Math.round(halfAt((j / Math.max(high - 1, 1)) * CUP) * size);
      for (let i = -half; i <= half; i++) {
        const u = i / Math.max(half, 1);
        const shade = 1.9 + 2.2 * bell(u + 0.5, 0.2) - 1.3 * bell(u - 0.32, 0.26) + 0.9 * bell(u - 0.8, 0.11) - (Math.abs(i) === half ? 1.1 : 0) + (j > high - 3 ? (j === high - 2 ? 1 : -0.6) : 0) + shine(i, j);
        field.dot(x + i, top + j, metal(kind, shade, x + i, top + j));
      }
    }
    // The opening, and the blood in it.
    const [wide, deep] = [Math.round(12 * size), 2.4 * size];
    const since = this.drop(field, x, top, kind, seconds);
    for (let j = -Math.ceil(deep); j <= deep; j++) {
      for (let i = -wide; i <= wide; i++) {
        const far = (i / wide) ** 2 + (j / deep) ** 2;
        if (far > 1.02) continue;
        const rim = (i / (wide - 1.6)) ** 2 + (j / (deep - 0.9)) ** 2 > 1;
        const ring = since < 0.7 && Math.abs(Math.abs(i) - since * 20 * size) < 1.2;
        field.dot(x + i, top + 1 + j, rim ? metal(kind, j > 0 ? 3.6 : 2.4, x + i, top + j) : ring ? 11 : (i + j * 3 + Math.floor(seconds * 4)) % 7 < 2 ? 9 : 8);
      }
    }
    RUNS.forEach(([beside, most], k) => {
      const at = x + Math.round(beside * wide);
      const from = top + 1 + Math.round(deep * Math.sqrt(1 - beside ** 2));
      const long = Math.round(most * size * (0.62 + 0.38 * Math.sin(seconds * 0.4 + k * 2.1 + kind)));
      field.rect(at, from, 2, long, 8);
      field.rect(at, from, 1, Math.max(long - 1, 1), 9);
      if (long > 3) field.rect(at - 1, from + long - 2, 4, 2, 7);
      field.dot(at, from + long - 2, 11);
    });
    this.glint(field, x, top, size, kind, seconds);
  }

  /** The drop that falls into this cup. Gives back how long ago the last one hit the blood. */
  private drop(field: Field, x: number, top: number, kind: number, seconds: number): number {
    const fall = Math.sqrt((2 * Math.max(top - 6, 1)) / GRAVITY);
    const now = (seconds + kind * 0.9) % EVERY[kind];
    if (now < fall) {
      const y = Math.round(5 + (GRAVITY / 2) * now * now);
      field.dot(x, y - 2, 7);
      field.rect(x - 1, y - 1, 2, 1, 8);
      field.rect(x - 1, y, 3, 2, 8);
      field.dot(x - 1, y, 11);
      return EVERY[kind];
    }
    const since = now - fall;
    if (since < 0.42) for (const side of [-1, 1]) field.dot(x + Math.round(side * since * 22), Math.round(top - 1 - 30 * since + 72 * since * since), 9);
    return since;
  }

  /** Now and then a cup flashes, always at another place. */
  private glint(field: Field, x: number, top: number, size: number, kind: number, seconds: number) {
    const time = seconds * 0.55 + kind * 0.37;
    const part = (time % 1) / 0.3;
    if (part > 1) return;
    const [dx, dy] = [[-7, 3], [9, 1], [-3, 10], [15, 6]][Math.floor(noise(Math.floor(time) * 7 + kind) * 4)];
    const [at, y] = [x + Math.round(dx * size), top + Math.round(dy * size)];
    const long = Math.round(4 * Math.sin(part * Math.PI));
    for (let k = -long; k <= long; k++) {
      field.dot(at + k, y, 13);
      field.dot(at, y + k, 13);
    }
    if (long > 2) field.rect(at - 1, y - 1, 3, 3, 13);
  }

  /** Heads and arms before the podium, black with the light of the sun on them. */
  private crowd(field: Field, seconds: number) {
    for (const { x, y, phase, arms } of this.heads) {
      const jump = Math.round(1.4 * Math.abs(Math.sin(seconds * 2.4 + phase)));
      const top = y - jump;
      if (arms) {
        for (const side of [-1, 1]) {
          const wave = Math.round(1.3 * Math.sin(seconds * 4.8 + phase + side));
          field.line(x + side * 4, top + 4, x + side * 5 + wave, top - 7, 1);
          field.line(x + side * 4 + 1, top + 4, x + side * 5 + wave + 1, top - 7, 1);
          field.rect(x + side * 5 + wave, top - 9, 2, 2, 5);
        }
      }
      field.rect(x - 5, top + 4, 11, field.height - top, 1);
      for (let j = -3; j <= 3; j++) {
        const half = [1, 2, 3, 3, 3, 2, 1][j + 3];
        field.rect(x - half, top + j, half * 2 + 1, 1, 1);
        if (j < 0) field.dot(x - half, top + j, 5);
      }
      field.rect(x - 1, top - 3, 3, 1, 6);
      field.rect(x - 5, top + 4, 3, 1, 4);
    }
  }
}
