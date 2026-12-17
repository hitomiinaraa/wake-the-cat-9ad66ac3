// World's Worst Alarm Clock: Wake the Cat
// A caption-free cartoon rendered with a tiny original rasterizer.
// No external dependencies: only node:fs and node:zlib.

import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";

type RGB = [number, number, number];

const OUT = 1024;
const SS = 2; // supersampling factor for smooth edges
const W = OUT * SS;
const buf = new Uint8Array(W * W * 3);

const INK: RGB = [43, 30, 24];
const WHITE: RGB = [255, 251, 240];
const CREAM: RGB = [255, 243, 214];
const ORANGE: RGB = [247, 145, 42];
const ORANGE_D: RGB = [214, 102, 24];
const ORANGE_L: RGB = [255, 178, 84];
const PINK: RGB = [244, 114, 140];
const RED: RGB = [225, 57, 53];
const RED_D: RGB = [178, 34, 38];
const GOLD: RGB = [250, 193, 55];
const GOLD_D: RGB = [224, 148, 28];
const TEAL: RGB = [35, 158, 160];
const TEAL_D: RGB = [22, 116, 124];
const BLUE: RGB = [96, 184, 232];
const SKY: RGB = [158, 216, 242];

function put(x: number, y: number, c: RGB): void {
  if (x < 0 || y < 0 || x >= W || y >= W) return;
  const i = (y * W + x) * 3;
  buf[i] = c[0]; buf[i + 1] = c[1]; buf[i + 2] = c[2];
}

function lerp(a: RGB, b: RGB, t: number): RGB {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

// Filled ellipse, optionally rotated (radians).
function ellipse(cx: number, cy: number, rx: number, ry: number, c: RGB, rot = 0): void {
  const cs = Math.cos(rot), sn = Math.sin(rot);
  const ext = Math.max(rx, ry) + 2;
  const x0 = Math.floor((cx - ext) * SS), x1 = Math.ceil((cx + ext) * SS);
  const y0 = Math.floor((cy - ext) * SS), y1 = Math.ceil((cy + ext) * SS);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = x / SS - cx, dy = y / SS - cy;
      const u = (dx * cs + dy * sn) / rx;
      const v = (-dx * sn + dy * cs) / ry;
      if (u * u + v * v <= 1) put(x, y, c);
    }
  }
}

function circle(cx: number, cy: number, r: number, c: RGB): void {
  ellipse(cx, cy, r, r, c);
}

// Ellipse with a thick dark outline.
function oEllipse(cx: number, cy: number, rx: number, ry: number, c: RGB, rot = 0, ow = 7): void {
  ellipse(cx, cy, rx + ow, ry + ow, INK, rot);
  ellipse(cx, cy, rx, ry, c, rot);
}

function oCircle(cx: number, cy: number, r: number, c: RGB, ow = 7): void {
  oEllipse(cx, cy, r, r, c, 0, ow);
}

type Pt = [number, number];

function poly(pts: Pt[], c: RGB): void {
  let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
  for (const [x, y] of pts) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  const x0 = Math.floor(minX * SS), x1 = Math.ceil(maxX * SS);
  const y0 = Math.floor(minY * SS), y1 = Math.ceil(maxY * SS);
  const n = pts.length;
  for (let y = y0; y <= y1; y++) {
    const py = y / SS;
    for (let x = x0; x <= x1; x++) {
      const px = x / SS;
      let inside = false;
      for (let i = 0, j = n - 1; i < n; j = i++) {
        const [xi, yi] = pts[i], [xj, yj] = pts[j];
        if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) {
          inside = !inside;
        }
      }
      if (inside) put(x, y, c);
    }
  }
}

// Thick round-capped line segment.
function capsule(x1: number, y1: number, x2: number, y2: number, w: number, c: RGB): void {
  const r = w / 2;
  const x0 = Math.floor((Math.min(x1, x2) - r - 2) * SS);
  const xE = Math.ceil((Math.max(x1, x2) + r + 2) * SS);
  const y0 = Math.floor((Math.min(y1, y2) - r - 2) * SS);
  const yE = Math.ceil((Math.max(y1, y2) + r + 2) * SS);
  const dx = x2 - x1, dy = y2 - y1;
  const len2 = dx * dx + dy * dy || 1;
  for (let y = y0; y <= yE; y++) {
    for (let x = x0; x <= xE; x++) {
      const px = x / SS, py = y / SS;
      let t = ((px - x1) * dx + (py - y1) * dy) / len2;
      t = Math.max(0, Math.min(1, t));
      const ex = px - (x1 + t * dx), ey = py - (y1 + t * dy);
      if (ex * ex + ey * ey <= r * r) put(x, y, c);
    }
  }
}

// Polyline through points (smooth curves sampled by caller).
function stroke(pts: Pt[], w: number, c: RGB): void {
  for (let i = 0; i + 1 < pts.length; i++) {
    capsule(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], w, c);
  }
}

function arc(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, w: number, c: RGB): void {
  const pts: Pt[] = [];
  const steps = Math.max(8, Math.floor(Math.abs(a1 - a0) * 40));
  for (let i = 0; i <= steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps;
    pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
  }
  stroke(pts, w, c);
}

function bez(p0: Pt, p1: Pt, p2: Pt, p3: Pt, steps = 36): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, u = 1 - t;
    pts.push([
      u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
    ]);
  }
  return pts;
}

function rrect(x: number, y: number, w: number, h: number, r: number, c: RGB): void {
  const x0 = Math.floor(x * SS), x1 = Math.ceil((x + w) * SS);
  const y0 = Math.floor(y * SS), y1 = Math.ceil((y + h) * SS);
  for (let yy = y0; yy <= y1; yy++) {
    for (let xx = x0; xx <= x1; xx++) {
      const px = xx / SS, py = yy / SS;
      const qx = Math.max(x + r, Math.min(px, x + w - r));
      const qy = Math.max(y + r, Math.min(py, y + h - r));
      const dx = px - qx, dy = py - qy;
      if (dx * dx + dy * dy <= r * r) put(xx, yy, c);
    }
  }
}

function oRrect(x: number, y: number, w: number, h: number, r: number, c: RGB, ow = 7): void {
  rrect(x - ow, y - ow, w + ow * 2, h + ow * 2, r + ow, INK);
  rrect(x, y, w, h, r, c);
}

// Polygon with thick outline.
function oPoly(pts: Pt[], c: RGB, ow = 13): void {
  const closed = [...pts, pts[0]];
  stroke(closed, ow, INK);
  poly(pts, c);
}

// Teardrop (sweat / water / drool).
function drop(cx: number, cy: number, s: number, c: RGB, rot = 0): void {
  const pts: Pt[] = [];
  for (let i = 0; i <= 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    // pointed top, round bottom
    const r = s * (0.72 + 0.45 * Math.sin(a));
    let x = Math.cos(a) * r * 0.78;
    let y = -Math.sin(a) * r - Math.max(0, Math.sin(a)) * s * 0.55;
    const cs = Math.cos(rot), sn = Math.sin(rot);
    pts.push([cx + x * cs - y * sn, cy + x * sn + y * cs]);
  }
  oPoly(pts, c, 9);
  circle(cx - s * 0.28, cy + s * 0.18, s * 0.2, WHITE);
}

// ---------------------------------------------------------------- scene

// Wall: warm dawn gradient.
for (let y = 0; y < W; y++) {
  const t = y / W;
  const c = t < 0.78
    ? lerp([255, 214, 158], [255, 171, 138], t / 0.78)
    : lerp([255, 171, 138], [244, 140, 120], (t - 0.78) / 0.22);
  for (let x = 0; x < W; x++) put(x, y, c);
}

// Window (top left) with rising sun.
oRrect(56, 48, 300, 300, 26, SKY, 9);
rrect(56, 48, 300, 150, 26, lerp(SKY, [255, 205, 170], 0.45));
// sun + rays
for (let i = 0; i < 8; i++) {
  const a = (i / 8) * Math.PI * 2 + 0.3;
  capsule(176 + Math.cos(a) * 62, 200 + Math.sin(a) * 62,
          176 + Math.cos(a) * 88, 200 + Math.sin(a) * 88, 11, GOLD);
}
oCircle(176, 200, 52, GOLD, 6);
circle(158, 183, 13, [255, 226, 130]);
// hills in window
poly([[56, 348], [56, 292], [150, 262], [250, 300], [356, 278], [356, 348]], [110, 190, 130]);
capsule(206, 52, 206, 344, 12, WHITE);
capsule(60, 198, 352, 198, 12, WHITE);
stroke([[56, 48], [356, 48], [356, 348], [56, 348], [56, 48]], 10, INK);
// curtains
oPoly([[48, 40], [116, 40], [96, 210], [110, 360], [52, 360], [66, 200]], RED, 11);
oPoly([[364, 40], [300, 40], [318, 210], [304, 360], [362, 360], [348, 200]], RED, 11);
capsule(40, 36, 372, 36, 14, INK);

// Framed fish picture on the wall.
oRrect(700, 84, 238, 176, 14, [255, 248, 232], 9);
rrect(700, 84, 238, 176, 14, [214, 240, 248]);
oEllipse(806, 172, 72, 40, ORANGE, 0, 7);
oPoly([[868, 172], [916, 132], [916, 212]], ORANGE_D, 10);
circle(772, 160, 9, INK);
arc(806, 172, 44, 30, -0.9, 0.9, 7, ORANGE_D);
circle(742, 118, 10, BLUE);
circle(766, 104, 7, BLUE);
stroke([[700, 84], [938, 84], [938, 260], [700, 260], [700, 84]], 9, INK);

// Floor + rug.
poly([[0, 806], [1024, 806], [1024, 1024], [0, 1024]], [146, 96, 84]);
capsule(0, 806, 1024, 806, 10, INK);
for (let i = 0; i < 5; i++) capsule(0, 852 + i * 42, 1024, 852 + i * 42, 5, [126, 80, 70]);
oEllipse(500, 938, 460, 74, [240, 120, 110], 0, 7);
ellipse(500, 938, 392, 54, [247, 150, 128]);
ellipse(500, 938, 300, 36, [240, 120, 110]);

// Bed: frame, mattress, pillow, blanket.
oRrect(418, 726, 590, 150, 30, [120, 72, 52], 8);
oRrect(404, 668, 604, 96, 34, WHITE, 8);
oEllipse(712, 612, 300, 118, [255, 248, 232], -0.05, 8); // pillow
ellipse(712, 612, 262, 92, [255, 252, 244], -0.05);
// blanket draped over the front of the bed
oPoly([[470, 742], [1006, 742], [1006, 892], [470, 892]], TEAL, 13);
for (let i = 0; i < 6; i++) {
  capsule(540 + i * 82, 756, 540 + i * 82, 878, 10, TEAL_D);
}
capsule(470, 742, 1006, 742, 12, INK);

// ------------------------------------------------------------- the cat
// Tail draped over the bed front, striped, tip curled.
const tail = bez([930, 700], [1010, 790], [960, 900], [852, 884]);
stroke(tail, 58, INK);
stroke(tail, 44, ORANGE);
for (const t of [0.22, 0.45, 0.68, 0.88]) {
  const p = tail[Math.floor(t * (tail.length - 1))];
  const q = tail[Math.min(tail.length - 1, Math.floor(t * (tail.length - 1)) + 3)];
  const dx = q[0] - p[0], dy = q[1] - p[1];
  const L = Math.hypot(dx, dy) || 1;
  capsule(p[0] - (dy / L) * 20, p[1] + (dx / L) * 20,
          p[0] + (dy / L) * 20, p[1] - (dx / L) * 20, 13, ORANGE_D);
}

// Hind legs splayed to the right, pink pads up.
oEllipse(862, 528, 86, 52, ORANGE, -0.5, 8);
oEllipse(916, 668, 88, 52, ORANGE, 0.35, 8);
oEllipse(908, 486, 42, 36, CREAM, -0.5, 6);
oEllipse(958, 690, 40, 34, CREAM, 0.35, 6);
for (const [fx, fy, fr] of [[908, 486, -0.5], [958, 690, 0.35]] as const) {
  ellipse(fx, fy + 8, 17, 13, PINK, fr);
  for (let i = -1; i <= 1; i++) {
    circle(fx + i * 19, fy - 16 + Math.abs(i) * 5, 8, PINK);
  }
}

// Body: huge, belly-up.
oEllipse(716, 626, 252, 178, ORANGE, -0.06, 9);
ellipse(716, 600, 226, 148, ORANGE_L, -0.06);
// side stripes
for (let i = 0; i < 4; i++) {
  arc(716, 626, 238 - i * 6, 164 - i * 6, -0.55 + i * 0.34, -0.28 + i * 0.34, 15, ORANGE_D);
  arc(716, 626, 238 - i * 6, 164 - i * 6, Math.PI + 0.28 - i * 0.34, Math.PI + 0.55 - i * 0.34, 15, ORANGE_D);
}
// cream belly
oEllipse(724, 656, 158, 118, CREAM, -0.04, 6);
ellipse(724, 640, 132, 94, [255, 248, 230], -0.04);
// belly button swirl
arc(724, 668, 17, 13, 0, Math.PI * 2, 7, ORANGE_D);
circle(724, 668, 5, ORANGE_D);

// Ears (behind head).
oPoly([[486, 468], [462, 372], [556, 420]], ORANGE, 13);
oPoly([[642, 428], [700, 348], [712, 456]], ORANGE, 13);
poly([[492, 448], [482, 396], [532, 424]], PINK);
poly([[656, 428], [690, 380], [694, 440]], PINK);
// earplug in the ear facing the clock
oCircle(498, 442, 17, TEAL, 5);
circle(498, 442, 7, TEAL_D);

// Head, blissfully asleep.
oCircle(592, 522, 128, ORANGE, 9);
ellipse(592, 500, 108, 100, ORANGE_L);
// forehead stripes
for (let i = -1; i <= 1; i++) {
  capsule(592 + i * 38, 404, 592 + i * 34, 444, 13, ORANGE_D);
}
// cheek stripes
capsule(478, 540, 516, 548, 12, ORANGE_D);
capsule(482, 572, 518, 574, 12, ORANGE_D);
capsule(706, 540, 668, 548, 12, ORANGE_D);
capsule(702, 572, 666, 574, 12, ORANGE_D);
// muzzle
ellipse(592, 578, 62, 44, CREAM);
// closed curved eyes (serene arcs)
arc(536, 516, 30, 22, Math.PI * 0.12, Math.PI * 0.88, 10, INK);
arc(648, 516, 30, 22, Math.PI * 0.12, Math.PI * 0.88, 10, INK);
// pink nose + tiny content smile
oPoly([[574, 556], [610, 556], [592, 576]], PINK, 8);
arc(574, 578, 18, 14, Math.PI * 0.05, Math.PI * 0.95, 8, INK);
arc(610, 578, 18, 14, Math.PI * 0.05, Math.PI * 0.95, 8, INK);
// whiskers
for (const s of [-1, 1]) {
  capsule(592 + s * 52, 562, 592 + s * 128, 546, 6, INK);
  capsule(592 + s * 54, 580, 592 + s * 130, 584, 6, INK);
  capsule(592 + s * 50, 596, 592 + s * 118, 618, 6, INK);
}
// blush
ellipse(500, 584, 24, 13, [250, 160, 140]);
ellipse(684, 584, 24, 13, [250, 160, 140]);
// drool drop at the mouth corner
drop(626, 626, 17, BLUE, 0.15);

// Front paw flopped over one eye, forearm draped from the body.
const flopArm = bez([768, 612], [742, 528], [706, 500], [668, 508]);
stroke(flopArm, 64, INK);
stroke(flopArm, 50, ORANGE);
oEllipse(638, 510, 60, 38, ORANGE, 0.55, 8);
ellipse(638, 510, 44, 25, ORANGE_L, 0.55);
for (let i = 0; i < 3; i++) {
  capsule(596 + i * 18, 532 + i * 7, 590 + i * 18, 552 + i * 7, 7, ORANGE_D);
}
// soft snore puffs drifting above the cat
oEllipse(772, 352, 44, 26, WHITE, 0, 6);
oEllipse(838, 316, 34, 21, WHITE, 0, 6);
oEllipse(726, 388, 28, 18, WHITE, 0, 6);
// Other front paw hanging limp off the bed front.
const limp = bez([560, 720], [540, 800], [556, 856], [592, 872]);
stroke(limp, 62, INK);
stroke(limp, 48, ORANGE);
oEllipse(596, 878, 36, 28, ORANGE, 0.3, 7);
for (let i = 0; i < 3; i++) {
  capsule(578 + i * 16, 892, 578 + i * 16, 904, 6, ORANGE_D);
}

// Giant snore bubble at the nose.
oCircle(498, 622, 42, [196, 232, 250], 6);
circle(482, 606, 12, WHITE);
circle(514, 640, 7, WHITE);

// ----------------------------------------------------------- the clock
const CX = 248, CY = 622, CR = 138;

// skinny legs, mid-scurry
capsule(CX - 52, CY + 118, CX - 92, CY + 196, 17, INK);
capsule(CX + 52, CY + 118, CX + 30, CY + 200, 17, INK);
oEllipse(CX - 108, CY + 204, 34, 16, RED_D, -0.15, 6);
oEllipse(CX + 44, CY + 208, 34, 16, RED_D, 0.1, 6);

// bells, drooping and shaking
for (const s of [-1, 1]) {
  capsule(CX + s * 62, CY - 108, CX + s * 108, CY - 156, 15, INK);
  oEllipse(CX + s * 128, CY - 168, 62, 44, GOLD, s * 0.65, 8);
  ellipse(CX + s * 116, CY - 182, 34, 20, [255, 222, 120], s * 0.65);
  arc(CX + s * 128, CY - 168, 74, 56, s > 0 ? -0.4 : Math.PI - 1.1, s > 0 ? 0.9 : Math.PI + 0.4, 8, INK);
}
// hammer between the bells
capsule(CX, CY - 128, CX + 26, CY - 186, 13, INK);
oCircle(CX + 30, CY - 192, 17, RED, 6);
// motion arcs around bells
arc(CX - 150, CY - 190, 52, 40, Math.PI * 0.7, Math.PI * 1.5, 9, INK);
arc(CX + 158, CY - 196, 52, 40, Math.PI * 1.5, Math.PI * 2.25, 9, INK);
arc(CX - 168, CY - 168, 74, 58, Math.PI * 0.75, Math.PI * 1.35, 9, INK);
arc(CX + 176, CY - 172, 74, 58, Math.PI * 1.6, Math.PI * 2.2, 9, INK);

// body: red rim, cream face
oCircle(CX, CY, CR, RED, 9);
circle(CX, CY, CR - 26, CREAM);
arc(CX, CY, CR - 26, CR - 26, 0, Math.PI * 2, 7, INK);
// tick marks only, no numerals
for (let i = 0; i < 12; i++) {
  const a = (i / 12) * Math.PI * 2;
  const big = i % 3 === 0;
  capsule(CX + Math.cos(a) * (CR - (big ? 52 : 44)), CY + Math.sin(a) * (CR - (big ? 52 : 44)),
          CX + Math.cos(a) * (CR - 34), CY + Math.sin(a) * (CR - 34), big ? 11 : 7, INK);
}
// hands pointing at morning (short hand up-left, long hand up)
capsule(CX, CY + 6, CX - 40, CY - 22, 15, INK);
capsule(CX, CY + 6, CX + 34, CY - 40, 11, INK);
oCircle(CX, CY + 6, 13, RED, 5);

// bulging eyes staring at the cat
for (const s of [-1, 1]) {
  oCircle(CX + s * 42, CY - 62, 27, WHITE, 6);
  circle(CX + s * 42 + 11, CY - 60, 11, INK);
  circle(CX + s * 42 + 15, CY - 65, 4, WHITE);
  // raised frantic brows
  capsule(CX + s * 66, CY - 102, CX + s * 22, CY - 92, 10, INK);
}
// open screaming mouth
oEllipse(CX + 6, CY + 66, 40, 46, [122, 30, 34], 0, 7);
ellipse(CX + 6, CY + 88, 26, 20, PINK);
rrect(CX - 26, CY + 26, 64, 16, 7, WHITE);
stroke([[CX - 26, CY + 42], [CX + 38, CY + 42]], 6, INK);

// sweat drops flying off
drop(CX - 168, CY - 66, 24, BLUE, -0.7);
drop(CX - 156, CY - 26, 20, BLUE, -1.0);
drop(CX + 150, CY - 96, 22, BLUE, 0.7);
drop(CX - 96, CY - 196, 19, BLUE, -0.4);
drop(CX + 96, CY - 222, 18, BLUE, 0.45);

// --- arms + every prop at once ---
// Left arm up, crashing a cymbal.
capsule(CX - 118, CY + 40, CX - 160, CY + 96, 16, INK);
oEllipse(CX - 164, CY + 52, 60, 30, GOLD, 0.5, 8);
ellipse(CX - 164, CY + 52, 37, 17, GOLD_D, 0.5);
oCircle(CX - 164, CY + 52, 13, GOLD, 5);
oCircle(CX - 154, CY + 100, 15, WHITE, 5);
arc(CX - 164, CY + 52, 78, 52, Math.PI * 0.55, Math.PI * 1.25, 9, INK);
arc(CX - 164, CY + 52, 96, 66, Math.PI * 0.62, Math.PI * 1.18, 9, INK);

// Top arm stretching a feather toward the cat's nose.
capsule(CX + 96, CY - 84, CX + 188, CY - 196, 16, INK);
oCircle(CX + 192, CY - 200, 15, WHITE, 5);
capsule(CX + 192, CY - 200, 550, 548, 9, [160, 110, 70]);
// feather vanes offset above the shaft, shrinking toward the nose
for (let i = 0; i < 6; i++) {
  const t = i / 5;
  const fx = 446 + t * 92, fy = 404 + t * 104;
  oEllipse(fx, fy, 72 - i * 9, 25 - i * 3, i % 2 ? [196, 160, 240] : [238, 222, 255], 0.78, 5);
}
capsule(CX + 192, CY - 200, 550, 548, 7, [160, 110, 70]);

// Right arm holding a megaphone to the cat's ear.
capsule(CX + 118, CY + 52, CX + 142, CY + 16, 16, INK);
oPoly([[CX + 118, CY - 22], [448, 448], [468, 612], [CX + 126, CY + 66]], RED, 13);
poly([[CX + 132, CY - 8], [440, 470], [448, 560], [CX + 138, CY + 40]], [240, 96, 88]);
oEllipse(458, 530, 28, 84, RED_D, 0.06, 7);
ellipse(458, 530, 15, 64, [122, 30, 34], 0.06);
oEllipse(CX + 122, CY + 22, 18, 44, GOLD, 0, 6);
oCircle(CX + 140, CY + 14, 15, WHITE, 5);

// Tipped bucket on the floor, water missing the cat entirely.
oPoly([[318, 876], [424, 876], [406, 966], [336, 966]], TEAL, 12);
capsule(318, 876, 424, 876, 15, INK);
arc(371, 876, 56, 36, Math.PI, Math.PI * 2, 9, INK);
ellipse(371, 922, 30, 24, TEAL_D);
capsule(330, 906, 414, 906, 9, TEAL_D);
oEllipse(452, 966, 74, 20, BLUE, 0, 6);
ellipse(430, 962, 34, 10, [170, 222, 248]);
drop(436, 918, 15, BLUE, 0.5);
drop(472, 900, 13, BLUE, 0.8);

// Spilled coffee cup, bottom left.
oEllipse(120, 956, 88, 24, [122, 74, 44], 0, 6);
ellipse(104, 950, 44, 12, [158, 104, 64]);
oPoly([[52, 900], [52, 952], [128, 940], [128, 912]], WHITE, 11);
oEllipse(128, 926, 13, 15, [122, 74, 44], 0, 6);
capsule(66, 902, 66, 950, 13, RED);
arc(84, 896, 24, 18, Math.PI, Math.PI * 2, 10, INK);
capsule(150, 940, 196, 952, 9, [122, 74, 44]);

// ------------------------------------------------------------ PNG out

function crc32(data: Uint8Array): number {
  let table = (crc32 as unknown as { t?: Uint32Array }).t;
  if (!table) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
    (crc32 as unknown as { t?: Uint32Array }).t = table;
  }
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = table[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  const crcData = new Uint8Array(4 + data.length);
  crcData.set(out.subarray(4, 8), 0);
  crcData.set(data, 4);
  view.setUint32(8 + data.length, crc32(crcData));
  return out;
}

// Downsample the supersampled buffer to the final image.
const raw = new Uint8Array(OUT * (1 + OUT * 3));
for (let y = 0; y < OUT; y++) {
  const row = y * (1 + OUT * 3);
  raw[row] = 0; // filter: none
  for (let x = 0; x < OUT; x++) {
    let r = 0, g = 0, b = 0;
    for (let dy = 0; dy < SS; dy++) {
      for (let dx = 0; dx < SS; dx++) {
        const i = ((y * SS + dy) * W + (x * SS + dx)) * 3;
        r += buf[i]; g += buf[i + 1]; b += buf[i + 2];
      }
    }
    const o = row + 1 + x * 3;
    const n = SS * SS;
    raw[o] = Math.round(r / n);
    raw[o + 1] = Math.round(g / n);
    raw[o + 2] = Math.round(b / n);
  }
}

const ihdr = new Uint8Array(13);
{
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, OUT);
  v.setUint32(4, OUT);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: truecolour RGB
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
}

const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  Buffer.from(chunk("IHDR", ihdr)),
  Buffer.from(chunk("IDAT", deflateSync(raw, { level: 9 }))),
  Buffer.from(chunk("IEND", new Uint8Array(0))),
]);

mkdirSync("/output", { recursive: true });
writeFileSync("/output/entry.png", png);
console.log(`wrote /output/entry.png (${png.length} bytes, ${OUT}x${OUT})`);
// the cat remains undefeated by mornings
