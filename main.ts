// Rubik's Cube solver: two-phase (Kociemba-style) search written from scratch.
// Phase 1 reduces to the <U,D,R2,F2,L2,B2> subgroup (oriented cubies, slice
// edges in the slice); phase 2 solves inside it. After a first solution, the
// search keeps enumerating phase-1 solutions and re-solving phase 2 with a
// tightening bound, keeping the shortest total, until a fixed node budget
// (work-based, never clock-based, so two runs write identical bytes) runs out.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---- cubie model -----------------------------------------------------------
// Corners: URF UFL ULB UBR DFR DLF DBL DRB (0..7)
// Edges:   UR UF UL UB DR DF DL DB FR FL BL BR (0..11)
// Facelet string: Kociemba order U,R,F,D,L,B, 9 per face.
const FACELET_CORNER = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const FACELET_EDGE = [
  [5, 10], [7, 19], [3, 37], [1, 46],
  [32, 16], [28, 25], [30, 43], [34, 52],
  [23, 12], [21, 41], [50, 39], [48, 14],
];
const CORNER_COLORS = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLORS = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// The six quarter turns as cubie permutations + orientation deltas.
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // U
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // R
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] }, // F
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // D
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // L
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] }, // B
];

function identity() {
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
}
function multiply(a, b) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { cp[i] = a.cp[b.cp[i]]; co[i] = (a.co[b.cp[i]] + b.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[i] = a.ep[b.ep[i]]; eo[i] = (a.eo[b.ep[i]] + b.eo[i]) % 2; }
  return { cp, co, ep, eo };
}
// All 18 moves (face*3 + power, power 0=quarter,1=half,2=counter-quarter)
const MOVES = [];
for (let f = 0; f < 6; f++) {
  let m = identity();
  for (let p = 0; p < 3; p++) { m = multiply(m, BASIC[f]); MOVES.push(m); }
}

function faceletsToCubie(s) {
  const c = identity();
  for (let i = 0; i < 8; i++) {
    const fl = FACELET_CORNER[i];
    let ori = 0;
    while (ori < 3 && s[fl[ori]] !== 'U' && s[fl[ori]] !== 'D') ori++;
    const cols = [s[fl[ori % 3]], s[fl[(ori + 1) % 3]], s[fl[(ori + 2) % 3]]].join('');
    c.cp[i] = CORNER_COLORS.indexOf(cols);
    c.co[i] = ori % 3;
  }
  for (let i = 0; i < 12; i++) {
    const fl = FACELET_EDGE[i];
    const a = s[fl[0]], b = s[fl[1]];
    let idx = EDGE_COLORS.indexOf(a + b);
    if (idx >= 0) { c.ep[i] = idx; c.eo[i] = 0; }
    else { c.ep[i] = EDGE_COLORS.indexOf(b + a); c.eo[i] = 1; }
  }
  return c;
}

// ---- coordinates -----------------------------------------------------------
const Cnk = [];
for (let n = 0; n <= 12; n++) { Cnk.push([]); for (let k = 0; k <= 12; k++) Cnk[n][k] = k > n ? 0 : (k === 0 || k === n) ? 1 : Cnk[n - 1][k - 1] + Cnk[n - 1][k]; }

function getTwist(c) { let t = 0; for (let i = 0; i < 7; i++) t = t * 3 + c.co[i]; return t; }
function setTwist(c, t) {
  let sum = 0;
  for (let i = 6; i >= 0; i--) { c.co[i] = t % 3; sum += c.co[i]; t = (t / 3) | 0; }
  c.co[7] = (3 - (sum % 3)) % 3;
}
function getFlip(c) { let f = 0; for (let i = 0; i < 11; i++) f = f * 2 + c.eo[i]; return f; }
function setFlip(c, f) {
  let sum = 0;
  for (let i = 10; i >= 0; i--) { c.eo[i] = f % 2; sum += c.eo[i]; f = (f / 2) | 0; }
  c.eo[11] = (2 - (sum % 2)) % 2;
}
function getSlice(c) {
  // positions of the 4 slice edges (ep >= 8), combination index
  let idx = 0, k = 4;
  for (let i = 11; i >= 0; i--) {
    if (c.ep[i] >= 8) { idx += Cnk[i][k]; k--; }
  }
  return idx;
}
function setSlice(c, idx) {
  const sliceEdges = [8, 9, 10, 11], otherEdges = [0, 1, 2, 3, 4, 5, 6, 7];
  let k = 4;
  for (let i = 11; i >= 0; i--) {
    if (idx >= Cnk[i][k]) { idx -= Cnk[i][k]; c.ep[i] = sliceEdges[--k]; }
    else c.ep[i] = otherEdges[i - k];
  }
}
function permIndex(p, n) {
  let idx = 0;
  for (let i = 0; i < n; i++) {
    let cnt = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) cnt++;
    idx = idx * (n - i) + cnt;
  }
  return idx;
}
function setPerm(p, idx, n) {
  const avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  for (let i = 0; i < n; i++) {
    const f = fact(n - 1 - i);
    const sel = (idx / f) | 0;
    idx -= sel * f;
    p[i] = avail.splice(sel, 1)[0];
  }
}
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
function fact(n) { return FACT[n]; }
function getCornerPerm(c) { return permIndex(c.cp, 8); }
function getEdgePerm8(c) { return permIndex(c.ep.slice(0, 8), 8); }
function getSlicePerm(c) {
  const rel = c.ep.slice(8).map((e) => e - 8);
  return permIndex(rel, 4);
}

// ---- move + pruning tables --------------------------------------------------
const PHASE2_MOVES = [0, 1, 2, 9, 10, 11, 4, 7, 13, 16]; // U U2 U' D D2 D' R2 F2 L2 B2

function buildMoveTable(size, get, set, moves) {
  const table = new Uint16Array(size * moves.length);
  const c = identity();
  for (let i = 0; i < size; i++) {
    set(c, i);
    for (let mi = 0; mi < moves.length; mi++) {
      table[i * moves.length + mi] = get(multiply(c, MOVES[moves[mi]]));
    }
  }
  return table;
}
function buildPrune(sizeA, sizeB, moveA, moveB, nMoves, startIdx = 0) {
  const table = new Int8Array(sizeA * sizeB).fill(-1);
  table[startIdx] = 0;
  let frontier = [startIdx], depth = 0, done = 1;
  while (done < sizeA * sizeB && frontier.length > 0) {
    depth++;
    const next = [];
    for (const idx of frontier) {
      const a = (idx / sizeB) | 0, b = idx % sizeB;
      for (let m = 0; m < nMoves; m++) {
        const na = moveA[a * nMoves + m], nb = moveB[b * nMoves + m];
        const nidx = na * sizeB + nb;
        if (table[nidx] === -1) { table[nidx] = depth; next.push(nidx); done++; }
      }
    }
    frontier = next;
  }
  return table;
}

const ALL18 = Array.from({ length: 18 }, (_, i) => i);
let twistMove, flipMove, sliceMove, cornerMove, edgeMove, slicePermMove;
let twistSlicePrune, flipSlicePrune, cornerSlicePrune, edgeSlicePrune;
function buildTables() {
  twistMove = buildMoveTable(2187, getTwist, setTwist, ALL18);
  flipMove = buildMoveTable(2048, getFlip, setFlip, ALL18);
  sliceMove = buildMoveTable(495, getSlice, setSlice, ALL18);
  cornerMove = buildMoveTable(40320, getCornerPerm, (c, i) => setPerm(c.cp, i, 8), PHASE2_MOVES);
  edgeMove = buildMoveTable(40320, getEdgePerm8, (c, i) => { const p = new Array(8); setPerm(p, i, 8); for (let j = 0; j < 8; j++) c.ep[j] = p[j]; for (let j = 8; j < 12; j++) c.ep[j] = j; }, PHASE2_MOVES);
  slicePermMove = buildMoveTable(24, getSlicePerm, (c, i) => { const p = new Array(4); setPerm(p, i, 4); for (let j = 0; j < 8; j++) c.ep[j] = j; for (let j = 0; j < 4; j++) c.ep[8 + j] = p[j] + 8; }, PHASE2_MOVES);
  // Slice coordinate of the solved cube is 494 (slice edges at positions 8-11),
  // so phase-1 pruning BFS starts at (0, 494) for both twist and flip.
  twistSlicePrune = buildPrune(2187, 495, twistMove, sliceMove, 18, 494);
  flipSlicePrune = buildPrune(2048, 495, flipMove, sliceMove, 18, 494);
  cornerSlicePrune = buildPrune(40320, 24, cornerMove, slicePermMove, 10);
  edgeSlicePrune = buildPrune(40320, 24, edgeMove, slicePermMove, 10);
}

// ---- search -----------------------------------------------------------------
let nodeBudget = 0;
let nodesUsed = 0;

const FACE_OF = (m) => (m / 3) | 0;
// Canonical move ordering: skip same face as previous; for opposite faces
// (U/D, R/L, F/B pairs are 0/3, 1/4, 2/5 in face index) enforce an order.
function moveAllowed(m, prev) {
  if (prev < 0) return true;
  const f = FACE_OF(m), pf = FACE_OF(prev);
  if (f === pf) return false;
  if (f === pf + 3) return false; // opposite face must come in canonical order
  return true;
}

function phase2Search(corner, edge, sliceP, maxLen, path) {
  // iterative deepening from lower bound
  const lb = Math.max(cornerSlicePrune[corner * 24 + sliceP], edgeSlicePrune[edge * 24 + sliceP]);
  for (let bound = lb; bound <= maxLen; bound++) {
    const sol = [];
    if (phase2Dfs(corner, edge, sliceP, bound, -1, sol)) return sol;
    if (nodesUsed > nodeBudget) return null;
  }
  return null;
}
function phase2Dfs(corner, edge, sliceP, depthLeft, prevMove, sol) {
  if (depthLeft === 0) return corner === 0 && edge === 0 && sliceP === 0;
  const h = Math.max(cornerSlicePrune[corner * 24 + sliceP], edgeSlicePrune[edge * 24 + sliceP]);
  if (h > depthLeft) return false;
  nodesUsed++;
  for (let mi = 0; mi < 10; mi++) {
    const m = PHASE2_MOVES[mi];
    if (!moveAllowed(m, prevMove)) continue;
    sol.push(m);
    if (phase2Dfs(cornerMove[corner * 10 + mi], edgeMove[edge * 10 + mi], slicePermMove[sliceP * 10 + mi], depthLeft - 1, m, sol)) return true;
    sol.pop();
    if (nodesUsed > nodeBudget) return false;
  }
  return false;
}

// Enumerate phase-1 solutions (coordinate-only DFS; the cubie is rebuilt from
// the move list at each leaf). For each solution, try phase 2 with the
// remaining allowance. Returns an improved [phase1, phase2] or null.
function phase1Dfs(twist, flip, slice, start, depthLeft, prevMove, sol1, best, budget) {
  if (nodesUsed > budget) return null;
  if (depthLeft === 0) {
    if (twist === 0 && flip === 0 && slice === 494) {
      let cubie = start;
      for (const m of sol1) cubie = multiply(cubie, MOVES[m]);
      const corner = getCornerPerm(cubie), edge = getEdgePerm8(cubie), sliceP = getSlicePerm(cubie);
      const allowance = best.len - 1 - sol1.length;
      if (allowance < 0) return null;
      const sol2 = phase2Search(corner, edge, sliceP, allowance, []);
      if (sol2) return { p1: sol1.slice(), p2: sol2 };
    }
    return null;
  }
  const h = Math.max(twistSlicePrune[twist * 495 + slice], flipSlicePrune[flip * 495 + slice]);
  if (h > depthLeft) return null;
  nodesUsed++;
  for (let m = 0; m < 18; m++) {
    if (!moveAllowed(m, prevMove)) continue;
    sol1.push(m);
    const r = phase1Dfs(twistMove[twist * 18 + m], flipMove[flip * 18 + m], sliceMove[slice * 18 + m], start, depthLeft - 1, m, sol1, best, budget);
    if (r) return r;
    sol1.pop();
    if (nodesUsed > budget) return null;
  }
  return null;
}

function solveCube(facelets, budget) {
  const start = faceletsToCubie(facelets);
  nodesUsed = 0;
  nodeBudget = budget;
  const twist0 = getTwist(start), flip0 = getFlip(start), slice0 = getSlice(start);
  // First solution: shortest phase 1 found by IDA, then optimal phase 2.
  let best = null;
  const lb1 = Math.max(twistSlicePrune[twist0 * 495 + slice0], flipSlicePrune[flip0 * 495 + slice0]);
  for (let d = lb1; d <= 14 && !best; d++) {
    best = phase1Dfs(twist0, flip0, slice0, start, d, -1, [], { len: 99 }, budget);
    if (best) best.len = best.p1.length + best.p2.length;
  }
  if (!best) return null;
  // Improvement: deeper phase-1 enumerations with tightening total bound.
  // After each improvement at a depth, re-run that depth (the tighter bound
  // may admit a still-shorter total from another phase-1 solution).
  for (let d = lb1; d <= 14; d++) {
    if (nodesUsed > budget) break;
    if (d >= best.len) break;
    let improved = true;
    while (improved && nodesUsed <= budget) {
      improved = false;
      const r = phase1Dfs(twist0, flip0, slice0, start, d, -1, [], best, budget);
      if (r) {
        const len = r.p1.length + r.p2.length;
        if (len < best.len) { best = { ...r, len }; improved = true; }
      }
    }
  }
  // Merge adjacent same-face moves across the phase boundary and inside.
  const merged = [];
  for (const m of [...best.p1, ...best.p2]) {
    const last = merged[merged.length - 1];
    if (last !== undefined && FACE_OF(last) === FACE_OF(m)) {
      const total = ((last % 3) + 1 + (m % 3) + 1) % 4;
      merged.pop();
      if (total !== 0) merged.push(FACE_OF(m) * 3 + total - 1);
    } else merged.push(m);
  }
  return merged;
}

const FACE_NAMES = 'URFDLB';
function moveName(m) {
  const f = FACE_NAMES[FACE_OF(m)], p = m % 3;
  return p === 0 ? f : p === 1 ? f + '2' : f + "'";
}

// ---- main -------------------------------------------------------------------
buildTables();
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const ids = readdirSync(I).sort();
// Fixed total work budget across the set (nodes), split evenly with carryover.
const TOTAL_BUDGET = 30000000;
let remaining = TOTAL_BUDGET;
for (let i = 0; i < ids.length; i++) {
  const id = ids[i];
  const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const perCube = Math.floor(remaining / (ids.length - i));
  const sol = solveCube(facelets, perCube);
  remaining -= Math.min(nodesUsed, perCube);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), sol ? sol.map(moveName).join(' ') + '\n' : '\n');
}
