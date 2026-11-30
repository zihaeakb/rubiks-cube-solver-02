// Rubik's Cube solver v2 — fresh implementation of Kociemba two-phase search.
// Written from the competition spec (kit generator/subject/cube.mjs cubie model)
// and the published two-phase algorithm description. No contestant code used.
// Deterministic: fixed node budgets only, never the wall clock.
// Entry: node main.ts, reads /input/<id>/cube.txt, writes /output/<id>/solution.txt
// (or MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR outside a container).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FACES = 'URFDLB';
// Corners URF,UFL,ULB,UBR,DFR,DLF,DBL,DRB ; edges UR,UF,UL,UB,DR,DF,DL,DB,FR,FL,BL,BR
const f = (face: string, n: number): number => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET: number[][] = [
  [f('U', 9), f('R', 1), f('F', 3)], [f('U', 7), f('F', 1), f('L', 3)],
  [f('U', 1), f('L', 1), f('B', 3)], [f('U', 3), f('B', 1), f('R', 3)],
  [f('D', 3), f('F', 9), f('R', 7)], [f('D', 1), f('L', 9), f('F', 7)],
  [f('D', 7), f('B', 9), f('L', 7)], [f('D', 9), f('R', 9), f('B', 7)],
];
const EDGE_FACELET: number[][] = [
  [f('U', 6), f('R', 2)], [f('U', 8), f('F', 2)], [f('U', 4), f('L', 2)], [f('U', 2), f('B', 2)],
  [f('D', 6), f('R', 8)], [f('D', 2), f('F', 8)], [f('D', 4), f('L', 8)], [f('D', 8), f('B', 8)],
  [f('F', 6), f('R', 4)], [f('F', 4), f('L', 6)], [f('B', 6), f('L', 4)], [f('B', 4), f('R', 6)],
];
const CORNER_COLOR: string[] = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR: string[] = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];
// The six face turns as cubie permutations/orientation deltas (spec model).
const BASIC: { cp: number[]; co: number[]; ep: number[]; eo: number[] }[] = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // U
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // R
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] }, // F
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // D
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // L
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] }, // B
];
// NOTE: the BASIC tables above are the spec's face turns in the same order as the
// kit's model (U,R,F,D,L,B); move number m = face*3 + power (0 quarter, 1 half, 2 counter).
const moveName = (m: number): string => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// ---- cubie state (plain arrays; cp/co length 8, ep/eo length 12) ----
type Cubie = { cp: number[]; co: number[]; ep: number[]; eo: number[] };
function solvedCubie(): Cubie {
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
}
function applyBasic(c: Cubie, b: { cp: number[]; co: number[]; ep: number[]; eo: number[] }): void {
  const cp = new Array(8); const co = new Array(8);
  for (let to = 0; to < 8; to++) { const from = b.cp[to]; cp[to] = c.cp[from]; co[to] = (c.co[from] + b.co[to]) % 3; }
  const ep = new Array(12); const eo = new Array(12);
  for (let to = 0; to < 12; to++) { const from = b.ep[to]; ep[to] = c.ep[from]; eo[to] = (c.eo[from] + b.eo[to]) % 2; }
  c.cp = cp; c.co = co; c.ep = ep; c.eo = eo;
}
function turn(c: Cubie, m: number): void {
  const b = BASIC[(m / 3) | 0];
  const n = (m % 3) + 1;
  for (let k = 0; k < n; k++) applyBasic(c, b);
}
function fromFacelets(s: string): Cubie | null {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = solvedCubie();
  const seenC = new Set<number>();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    c.cp[i] = j; c.co[i] = ori;
  }
  const seenE = new Set<number>();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]]; const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    c.ep[i] = j; c.eo[i] = o;
  }
  return c;
}
function toFacelets(c: Cubie): string {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
  for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
  return out.join('');
}

// ---- coordinates ----
// twist 0..2186 from co[0..6]; flip 0..2047 from eo[0..10];
// slice 0..494: rank of the positions of slice edges (cubies 8,9,10,11 = FR,FL,BL,BR).
const Cnk: number[][] = [];
for (let n = 0; n <= 12; n++) { Cnk[n] = []; for (let k = 0; k <= 4; k++) Cnk[n][k] = 0; }
for (let n = 0; n <= 12; n++) { Cnk[n][0] = 1; if (n <= 4) Cnk[n][n] = 1; for (let k = 1; k <= Math.min(4, n - 1); k++) Cnk[n][k] = Cnk[n - 1][k - 1] + Cnk[n - 1][k]; }
function twistOf(c: Cubie): number { let t = 0; for (let i = 0; i < 7; i++) t = t * 3 + c.co[i]; return t; }
function flipOf(c: Cubie): number { let t = 0; for (let i = 0; i < 11; i++) t = t * 2 + c.eo[i]; return t; }
function sliceOf(c: Cubie): number {
  const pos: number[] = [];
  for (let i = 0; i < 12; i++) if (c.ep[i] >= 8) pos.push(i);
  return Cnk[pos[0]][1] + Cnk[pos[1]][2] + Cnk[pos[2]][3] + Cnk[pos[3]][4];
}
function sliceCubie(slice: number): Cubie {
  // unrank: positions q0<q1<q2<q3 with rank = C(q0,1)+C(q1,2)+C(q2,3)+C(q3,4);
  // find largest positions first (k=4 down to 1).
  const c = solvedCubie();
  let rem = slice;
  const pos: number[] = [0, 0, 0, 0];
  let upper = 12;
  for (let k = 4; k >= 1; k--) {
    let q = upper - 1;
    while (q >= 0 && Cnk[q][k] > rem) q--;
    pos[k - 1] = q; rem -= Cnk[q][k]; upper = q;
  }
  // place slice cubies 8..11 at pos[], other edges keep identity order in remaining slots
  const others = [0, 1, 2, 3, 4, 5, 6, 7];
  let oi = 0;
  const isSlicePos = new Set(pos);
  for (let i = 0; i < 12; i++) {
    if (isSlicePos.has(i)) c.ep[i] = 8 + pos.indexOf(i);
    else c.ep[i] = others[oi++];
  }
  return c;
}
function permIndex(p: number[]): number {
  // Lehmer code (factorial number system) for a permutation of 0..n-1
  let idx = 0;
  const n = p.length;
  for (let i = 0; i < n; i++) {
    let smaller = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) smaller++;
    idx = idx * (n - i) + smaller;
  }
  return idx;
}
// Permutation index of the 8 non-slice edges (positions 0..7) — the phase-2
// edge coordinate (closed under G1 moves, which preserve the slice partition).
function edge8PermOf(c: Cubie): number { return permIndex(c.ep.slice(0, 8)); }
function permFromIndex(idx: number, n: number): number[] {
  const elems: number[] = [];
  for (let i = 0; i < n; i++) elems.push(i);
  const out: number[] = new Array(n);
  let rem = idx;
  for (let i = 0; i < n; i++) {
    const f = fact(n - 1 - i);
    const q = Math.floor(rem / f); rem = rem % f;
    out[i] = elems.splice(q, 1)[0];
  }
  return out;
}
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
function fact(n: number): number { return FACT[n]; }
function cornPermOf(c: Cubie): number { return permIndex(c.cp); }
function edgePermOf(c: Cubie): number {
  // permutation of the 8 U/D edges (cubies 0..7) over the 8 non-slice positions (0..7)
  const p: number[] = [];
  for (let i = 0; i < 8; i++) p.push(c.ep[i]);
  return permIndex(p);
}
function slicePermOf(c: Cubie): number {
  // permutation of slice cubies 8..11 over slice positions 8..11
  const p: number[] = [];
  for (let i = 8; i < 12; i++) p.push(c.ep[i] - 8);
  return permIndex(p);
}

// ---- move tables (generated from the cubie model) ----
const P2MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16]; // U,U2,U',D,D2,D',R2,L2,F2,B2
function coFromTwist(t: number): number[] {
  const co = new Array(8).fill(0);
  let sum = 0;
  for (let i = 0; i < 7; i++) { const p = Math.floor(t / (3 ** (6 - i))) % 3; co[i] = p; sum += p; }
  co[7] = (3 - (sum % 3)) % 3;
  return co;
}
function eoFromFlip(t: number): number[] {
  const eo = new Array(12).fill(0);
  let sum = 0;
  for (let i = 0; i < 11; i++) { const b = (t >> (10 - i)) & 1; eo[i] = b; sum += b; }
  eo[11] = sum % 2;
  return eo;
}
let TWIST_MOVE: Int32Array | null = null;
let FLIP_MOVE: Int32Array | null = null;
let SLICE_MOVE: Int32Array | null = null;
let CORN_MOVE: Int32Array | null = null; // [40320][10] phase-2 moves
let EDGE_MOVE: Int32Array | null = null; // [40320][10]
let SLICEP_MOVE: Int32Array | null = null; // [24][10]
let PRUN_TWIST_SLICE: Uint8Array | null = null; // [495][2187]
let PRUN_FLIP_SLICE: Uint8Array | null = null; // [495][2048]
let PRUN_CORN_SLICE: Uint8Array | null = null; // [24][40320]
let PRUN_EDGE_SLICE: Uint8Array | null = null; // [24][40320]

function buildMoveTables(): void {
  const tm = new Int32Array(2187 * 18);
  for (let t = 0; t < 2187; t++) {
    for (let m = 0; m < 18; m++) {
      const c = solvedCubie(); c.co = coFromTwist(t); turn(c, m); tm[t * 18 + m] = twistOf(c);
    }
  }
  TWIST_MOVE = tm;
  const fm = new Int32Array(2048 * 18);
  for (let t = 0; t < 2048; t++) {
    for (let m = 0; m < 18; m++) {
      const c = solvedCubie(); c.eo = eoFromFlip(t); turn(c, m); fm[t * 18 + m] = flipOf(c);
    }
  }
  FLIP_MOVE = fm;
  const sm = new Int32Array(495 * 18);
  for (let s = 0; s < 495; s++) {
    for (let m = 0; m < 18; m++) {
      const c = sliceCubie(s); turn(c, m); sm[s * 18 + m] = sliceOf(c);
    }
  }
  SLICE_MOVE = sm;
  const cm = new Int32Array(40320 * 10);
  for (let p = 0; p < 40320; p++) {
    for (let k = 0; k < 10; k++) {
      const c = solvedCubie(); c.cp = permFromIndex(p, 8); turn(c, P2MOVES[k]); cm[p * 10 + k] = cornPermOf(c);
    }
  }
  CORN_MOVE = cm;
  const em = new Int32Array(40320 * 10);
  for (let p = 0; p < 40320; p++) {
    for (let k = 0; k < 10; k++) {
      const c = solvedCubie(); c.ep = permFromIndex(p, 8).concat([8, 9, 10, 11]); turn(c, P2MOVES[k]); em[p * 10 + k] = edge8PermOf(c);
    }
  }
  EDGE_MOVE = em;
  const spm = new Int32Array(24 * 10);
  for (let p = 0; p < 24; p++) {
    for (let k = 0; k < 10; k++) {
      const c = solvedCubie(); c.ep = [0, 1, 2, 3, 4, 5, 6, 7].concat(permFromIndex(p, 4).map((x) => x + 8)); turn(c, P2MOVES[k]); spm[p * 10 + k] = slicePermOf(c);
    }
  }
  SLICEP_MOVE = spm;
}

// BFS pruning table over a product space. coordA/coordB sizes, move tables
// (flat [nA][nMoves] and [nB][nMoves]), start (a0,b0). Returns Uint8Array depths.
function bfsPrun(nA: number, nB: number, moveA: Int32Array, moveB: Int32Array, nMoves: number, a0: number, b0: number): Uint8Array {
  const N = nA * nB;
  const dist = new Uint8Array(N).fill(255);
  const q = new Int32Array(N);
  let head = 0; let tail = 0;
  const start = a0 * nB + b0;
  dist[start] = 0; q[tail++] = start;
  while (head < tail) {
    const cur = q[head++];
    const a = Math.floor(cur / nB); const b = cur % nB;
    const d = dist[cur];
    for (let m = 0; m < nMoves; m++) {
      const na = moveA[a * nMoves + m]; const nb = moveB[b * nMoves + m];
      const ni = na * nB + nb;
      if (dist[ni] === 255) { dist[ni] = d + 1; q[tail++] = ni; }
    }
  }
  return dist;
}

function buildPrunTables(): void {
  // phase 1: (slice, twist) and (slice, flip); solved slice = 494, twist/flip = 0
  PRUN_TWIST_SLICE = bfsPrun(495, 2187, SLICE_MOVE!, TWIST_MOVE!, 18, 494, 0);
  PRUN_FLIP_SLICE = bfsPrun(495, 2048, SLICE_MOVE!, FLIP_MOVE!, 18, 494, 0);
  // phase 2: (slicePerm, cornPerm) and (slicePerm, edgePerm); solved slicePerm = 0
  PRUN_CORN_SLICE = bfsPrun(24, 40320, SLICEP_MOVE!, CORN_MOVE!, 10, 0, 0);
  PRUN_EDGE_SLICE = bfsPrun(24, 40320, SLICEP_MOVE!, EDGE_MOVE!, 10, 0, 0);
}

function ensureTables(): void {
  if (!TWIST_MOVE) buildMoveTables();
  if (!PRUN_TWIST_SLICE) buildPrunTables();
  if (!CORN_MOVE18) buildMoveTables18();
}

// ---- multi-axis: relabel facelets so a different face becomes "up" ----
// A whole-cube rotation, computed exactly from 3D facelet coordinates.
// Facelet i (face = i/9 in U,R,F,D,L,B; k = i%9, r = k/3, c = k%3) has a 3D
// position and outward normal; a rotation moves it to a new position/normal,
// which identifies the destination facelet index. Colours are renamed by the
// face the old face rotated to. This handles the within-face rotations that a
// naive block permutation gets wrong.
// axis 0: identity (U/D up).
// axis 1: rotate about the F-B axis so R becomes up: (x,y,z) -> (-y,x,z).
// axis 2: rotate about the R-L axis so F becomes up: (x,y,z) -> (x,z,-y).
function faceletPos(i: number): [number, number, number] {
  const face = (i / 9) | 0; const k = i % 9; const r = (k / 3) | 0; const c = k % 3;
  switch (face) {
    case 0: return [c - 1, 1, r - 1];       // U
    case 1: return [1, 1 - r, 1 - c];       // R
    case 2: return [c - 1, 1 - r, 1];       // F
    case 3: return [c - 1, -1, 1 - r];      // D
    case 4: return [-1, 1 - r, c - 1];      // L
    default: return [1 - c, 1 - r, -1];     // B
  }
}
function faceletNormal(i: number): [number, number, number] {
  const face = (i / 9) | 0;
  return [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]][face] as [number, number, number];
}
const POS_TO_INDEX = new Map<string, number>();
for (let i = 0; i < 54; i++) {
  const p = faceletPos(i); const n = faceletNormal(i);
  POS_TO_INDEX.set(p.join(',') + '|' + n.join(','), i);
}
const AXIS_ROT: ((x: number, y: number, z: number) => [number, number, number])[] = [
  (x, y, z) => [x, y, z],
  (x, y, z) => [-y, x, z],
  (x, y, z) => [x, z, -y],
];
const AXIS_RENAME: Record<string, string>[] = [
  { U: 'U', R: 'R', F: 'F', D: 'D', L: 'L', B: 'B' },
  { U: 'L', R: 'U', F: 'F', D: 'R', L: 'D', B: 'B' },
  { U: 'B', R: 'R', F: 'U', D: 'F', L: 'L', B: 'D' },
];
// old face index -> new face index for the move un-mapping (a move on new face
// nf is a move on the old face that rotated into nf).
const AXIS_OLDFACE: number[][] = [
  [0, 1, 2, 3, 4, 5],
  [1, 3, 2, 4, 0, 5],
  [2, 1, 3, 5, 4, 0],
];
function relabel(s: string, axis: number): string {
  const rot = AXIS_ROT[axis]; const rename = AXIS_RENAME[axis];
  const out = new Array<string>(54);
  for (let i = 0; i < 54; i++) {
    const p = faceletPos(i); const n = faceletNormal(i);
    const np = rot(p[0], p[1], p[2]); const nn = rot(n[0], n[1], n[2]);
    const j = POS_TO_INDEX.get(np.join(',') + '|' + nn.join(','));
    if (j === undefined) throw new Error('rotation lookup failed');
    out[j] = rename[s[i]];
  }
  return out.join('');
}
// Map a solved move list back from relabeled faces to original faces.
function unmapMoves(moves: number[], axis: number): number[] {
  const oldFace = AXIS_OLDFACE[axis];
  return moves.map((m) => oldFace[(m / 3) | 0] * 3 + (m % 3));
}
let nodeBudget = 0; // shared remaining node budget
let nodesUsed = 0;
function h1Of(tw: number, fl: number, sl: number): number {
  const a = PRUN_TWIST_SLICE![sl * 2187 + tw];
  const b = PRUN_FLIP_SLICE![sl * 2048 + fl];
  return a > b ? a : b;
}
function h2Of(cp: number, ep: number, sp: number): number {
  const a = PRUN_CORN_SLICE![sp * 40320 + cp];
  const b = PRUN_EDGE_SLICE![sp * 40320 + ep];
  return a > b ? a : b;
}
function faceOf(m: number): number { return (m / 3) | 0; }

// Phase-2 IDA*: state (corn, edge, sliceP). Finds the SHORTEST solution with
// length <= maxDepth (iterative deepening from h2). Returns P2 move numbers or null.
// `out` receives the moves (as move numbers 0..17 via P2MOVES).
function phase2Search(corn: number, edge: number, sp: number, maxDepth: number): number[] | null {
  const h = h2Of(corn, edge, sp);
  for (let lim = h; lim <= maxDepth; lim++) {
    const path: number[] = [];
    if (phase2DFS(corn, edge, sp, lim, -1, path)) return path;
    if (nodeBudget <= 0) return null;
  }
  return null;
}
function phase2DFS(corn: number, edge: number, sp: number, depth: number, prevFace: number, path: number[]): boolean {
  if (corn === 0 && edge === 0 && sp === 0) return true;
  if (depth === 0) return false;
  if (h2Of(corn, edge, sp) > depth) return false;
  if (nodeBudget <= 0) return false;
  nodeBudget--; nodesUsed++;
  for (let k = 0; k < 10; k++) {
    const m = P2MOVES[k];
    const f = faceOf(m);
    if (f === prevFace) continue;
    const nc = CORN_MOVE![corn * 10 + k];
    const ne = EDGE_MOVE![edge * 10 + k];
    const ns = SLICEP_MOVE![sp * 10 + k];
    path.push(m);
    if (phase2DFS(nc, ne, ns, depth - 1, f, path)) return true;
    path.pop();
    if (nodeBudget <= 0) return false;
  }
  return false;
}

// Phase-1 DFS, bounded by a hard phase-1 depth cap `maxDepth` (prune
// depth + h1 > maxDepth) and by the improvement target `best.len`.
// At every node where the cube is in G1 (h1 == 0), try optimal phase-2 with
// the remaining depth budget (best.len - 1 - depth). Updates `best` when a
// shorter solution is found.
type Best = { len: number; moves: number[] };
function phase1DFS(tw: number, fl: number, sl: number, corn: number, depth: number, prevFace: number, path: number[], best: Best, maxDepth: number, ep0: number[]): void {
  if (nodeBudget <= 0) return;
  // in G1? (twist==0 && flip==0 && slice==494)
  if (tw === 0 && fl === 0 && sl === 494) {
    const remain = best.len - 1 - depth;
    if (remain >= 0) {
      // Rebuild the edge coordinates at this G1 node from the move path.
      const g1ep = applyEdgePath(ep0, path);
      const e8 = permIndex(g1ep.slice(0, 8));
      const sp = permIndex([g1ep[8] - 8, g1ep[9] - 8, g1ep[10] - 8, g1ep[11] - 8]);
      const p2 = phase2Search(corn, e8, sp, remain);
      if (p2 !== null) {
        const total = depth + p2.length;
        if (total < best.len) { best.len = total; best.moves = path.concat(p2); }
      }
    }
    if (nodeBudget <= 0) return;
  }
  // prune: phase-1 distance alone must fit in the depth cap and leave room
  // for a better total.
  const h = h1Of(tw, fl, sl);
  if (depth + h > maxDepth) return;
  if (depth + h >= best.len) return;
  if (depth >= maxDepth) return;
  nodeBudget--; nodesUsed++;
  for (let m = 0; m < 18; m++) {
    const f = faceOf(m);
    if (f === prevFace) continue;
    const ntw = TWIST_MOVE![tw * 18 + m];
    const nfl = FLIP_MOVE![fl * 18 + m];
    const nsl = SLICE_MOVE![sl * 18 + m];
    const nc = CORN_MOVE_PHASE1(corn, m);
    path.push(m);
    phase1DFS(ntw, nfl, nsl, nc, depth + 1, f, path, best, maxDepth, ep0);
    path.pop();
    if (nodeBudget <= 0) return;
  }
}
// Phase-1 needs corn/edge/slicePerm coordinates too (for phase-2 at G1 nodes).
// We maintain them with full 18-move tables built lazily from the cubie model.
let CORN_MOVE18: Int32Array | null = null;
// Only the corner-perm 18-move table is valid in phase 1: the full 12-edge
// permutation (479M) has no table, and the 8-edge / slice-perm coordinates are
// not closed under quarter turns of R/F/L/B (they move slice edges in and out
// of the slice). Phase 1 therefore tracks twist/flip/slice/corner via tables
// and rebuilds the edge coordinates from the move path at G1 nodes.
function buildMoveTables18(): void {
  const cm = new Int32Array(40320 * 18);
  for (let p = 0; p < 40320; p++) {
    for (let m = 0; m < 18; m++) {
      const c = solvedCubie(); c.cp = permFromIndex(p, 8); turn(c, m); cm[p * 18 + m] = cornPermOf(c);
    }
  }
  CORN_MOVE18 = cm;
}
function CORN_MOVE_PHASE1(corn: number, m: number): number { return CORN_MOVE18![corn * 18 + m]; }

// Edge permutation of a full move (face x 3 + power) as an index array:
// newEp[to] = oldEp[EDGE_PERM18[m][to]]. Precomputed once.
let EDGE_PERM18: number[][] | null = null;
function buildEdgePerm18(): void {
  EDGE_PERM18 = [];
  for (let m = 0; m < 18; m++) {
    const face = BASIC[(m / 3) | 0];
    let perm = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    for (let k = 0; k <= m % 3; k++) {
      const np = new Array<number>(12);
      for (let to = 0; to < 12; to++) np[to] = perm[face.ep[to]];
      perm = np;
    }
    EDGE_PERM18.push(perm);
  }
}
// Apply a move path to an edge array; returns the resulting edge array.
function applyEdgePath(ep0: number[], path: number[]): number[] {
  if (!EDGE_PERM18) buildEdgePerm18();
  let ep = ep0.slice();
  const scratch = new Array<number>(12);
  for (const m of path) {
    const perm = EDGE_PERM18![m];
    for (let to = 0; to < 12; to++) scratch[to] = ep[perm[to]];
    for (let to = 0; to < 12; to++) ep[to] = scratch[to];
  }
  return ep;
}

// Solve one cube with a node budget. Returns the best move list found (or null).
// Iterates the phase-1 depth cap D from the phase-1 distance h1 upward:
// each pass enumerates G1 nodes at phase-1 depth <= D and runs optimal phase-2
// on them, keeping the best total. Deeper D adds more G1 prefixes (shorter
// phase-2) with diminishing returns, so we stop 3 past h1 or when the budget
// runs out.
function solveOne(cube: Cubie, budget: number): number[] | null {
  nodeBudget = budget; nodesUsed = 0;
  const tw = twistOf(cube); const fl = flipOf(cube); const sl = sliceOf(cube);
  const corn = cornPermOf(cube);
  const ep0 = cube.ep.slice();
  const best: Best = { len: 25, moves: [] };
  const h1 = h1Of(tw, fl, sl);
  for (let D = h1; D <= h1 + 4 && nodeBudget > 0; D++) {
    phase1DFS(tw, fl, sl, corn, 0, -1, [], best, D, ep0);
  }
  return best.moves.length ? best.moves : null;
}

export { ensureTables, buildMoveTables18, solveOne, solveMultiAxis, fromFacelets, toFacelets, moveName, twistOf, flipOf, sliceOf, h1Of, h2Of, phase2Search, cornPermOf, edge8PermOf, slicePermOf, TWIST_MOVE, FLIP_MOVE, SLICE_MOVE, CORN_MOVE18, applyEdgePath, relabel, unmapMoves };
export function debugCube(cube: Cubie): { tw: number; fl: number; sl: number; corn: number; e8: number; sp: number; h1: number } {
  ensureTables();
  const tw = twistOf(cube); const fl = flipOf(cube); const sl = sliceOf(cube);
  const corn = cornPermOf(cube); const e8 = edge8PermOf(cube); const sp = slicePermOf(cube);
  return { tw, fl, sl, corn, e8, sp, h1: h1Of(tw, fl, sl) };
}

// Solve one cube in all 3 axes (U/D, R/L, F/B as "up") by relabeling the
// facelets, and return the shortest solution. Budget is split evenly.
function solveMultiAxis(s: string, budget: number): number[] | null {
  const per = Math.floor(budget / 3);
  let best: number[] | null = null;
  for (let a = 0; a < 3; a++) {
    const c = fromFacelets(relabel(s, a));
    if (!c) continue;
    const sol = solveOne(c, per);
    if (sol) {
      const unmapped = unmapMoves(sol, a);
      if (!best || unmapped.length < best.length) best = unmapped;
    }
  }
  return best;
}
function main(): void {
  ensureTables();
  buildMoveTables18();
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  const ids = readdirSync(I).sort();
  const cubes: { id: string; cube: Cubie; facelets: string }[] = [];
  for (const id of ids) {
    const s = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
    const c = fromFacelets(s);
    if (!c) throw new Error('bad cube ' + id);
    cubes.push({ id, cube: c, facelets: s });
  }
  const n = cubes.length;
  // Total node budget for the whole set (tuned: local wall ~35s incl. tables).
  const TOTAL_BUDGET = 90000000;
  const results: (number[] | null)[] = new Array(n).fill(null);
  const lens: number[] = new Array(n).fill(99);
  // Pass 1: even split.
  const share1 = Math.floor(TOTAL_BUDGET * 0.6 / n);
  let used = 0;
  for (let i = 0; i < n; i++) {
    const sol = solveMultiAxis(cubes[i].facelets, share1);
    used += nodesUsed;
    if (sol) { results[i] = sol; lens[i] = sol.length; }
  }
  // Pass 2: remaining budget to the worst cubes first.
  let remain = TOTAL_BUDGET - used;
  const order = [...Array(n).keys()].sort((a, b) => lens[b] - lens[a] || a - b);
  for (const i of order) {
    if (remain <= 0) break;
    const share = Math.floor(remain / 2);
    if (share < 1000) break;
    // Re-solve from scratch with a bigger budget, keeping the better result.
    const sol = solveMultiAxis(cubes[i].facelets, share);
    used += nodesUsed;
    remain = TOTAL_BUDGET - used;
    if (sol && sol.length < lens[i]) { results[i] = sol; lens[i] = sol.length; }
  }
  // Fallback: any cube still unsolved gets a plain two-phase with a fresh budget.
  for (let i = 0; i < n; i++) {
    if (!results[i]) {
      const sol = solveMultiAxis(cubes[i].facelets, 2000000);
      if (sol) { results[i] = sol; lens[i] = sol.length; }
    }
  }
  for (let i = 0; i < n; i++) {
    const sol = results[i] ?? [];
    mkdirSync(join(O, cubes[i].id), { recursive: true });
    writeFileSync(join(O, cubes[i].id, 'solution.txt'), sol.map(moveName).join(' ') + '\n');
  }
}

if (process.argv[1] && process.argv[1].endsWith('main.ts')) main();
