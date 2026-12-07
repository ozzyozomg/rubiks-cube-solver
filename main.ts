// Rubik's Cube solver: Kociemba two-phase search with runtime-generated move and pruning
// tables, several phase-1 solutions tried per cube, the shortest total kept. Deterministic:
// every cutoff is a node count, never a clock. Input: /input/<id>/cube.txt (54 facelets,
// Kociemba order U R F D L B). Output: /output/<id>/solution.txt (space-separated moves).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Cubie numbering: corners URF UFL ULB UBR DFR DLF DBL DRB; edges UR UF UL UB DR DF DL DB FR FL BL BR.
const BM = [ // the six quarter turns U R F D L B as [cp, co, ep, eo]
  [[3,0,1,2,4,5,6,7],[0,0,0,0,0,0,0,0],[3,0,1,2,4,5,6,7,8,9,10,11],[0,0,0,0,0,0,0,0,0,0,0,0]],
  [[4,1,2,0,7,5,6,3],[2,0,0,1,1,0,0,2],[8,1,2,3,11,5,6,7,4,9,10,0],[0,0,0,0,0,0,0,0,0,0,0,0]],
  [[1,5,2,3,0,4,6,7],[1,2,0,0,2,1,0,0],[0,9,2,3,4,8,6,7,1,5,10,11],[0,1,0,0,0,1,0,0,1,1,0,0]],
  [[0,1,2,3,5,6,7,4],[0,0,0,0,0,0,0,0],[0,1,2,3,5,6,7,4,8,9,10,11],[0,0,0,0,0,0,0,0,0,0,0,0]],
  [[0,2,6,3,4,1,5,7],[0,1,2,0,0,2,1,0],[0,1,10,3,4,5,9,7,8,2,6,11],[0,0,0,0,0,0,0,0,0,0,0,0]],
  [[0,1,3,7,4,5,2,6],[0,0,1,2,0,0,2,1],[0,1,2,11,4,5,6,10,8,9,3,7],[0,0,0,1,0,0,0,1,0,0,1,1]],
];
const ID = [[0,1,2,3,4,5,6,7],[0,0,0,0,0,0,0,0],[0,1,2,3,4,5,6,7,8,9,10,11],[0,0,0,0,0,0,0,0,0,0,0,0]];
function mul(a, b) { // cube a followed by move-cubie b
  const cp = [], co = [], ep = [], eo = [];
  for (let i = 0; i < 8; i++) { const f = b[0][i]; cp[i] = a[0][f]; co[i] = (a[1][f] + b[1][i]) % 3; }
  for (let i = 0; i < 12; i++) { const f = b[2][i]; ep[i] = a[2][f]; eo[i] = (a[3][f] + b[3][i]) % 2; }
  return [cp, co, ep, eo];
}
const MV = []; // 18 moves: face*3 + power (0 quarter, 1 half, 2 counter-quarter)
for (let f = 0; f < 6; f++) { let c = ID; for (let p = 0; p < 3; p++) { c = mul(c, BM[f]); MV[f * 3 + p] = c; } }
const FACE = m => (m / 3) | 0;
const P2M = [0,1,2,9,10,11,4,13,7,16]; // phase-2 moves U U2 U' D D2 D' R2 L2 F2 B2

// Facelets -> cubie cube.
const CF = [[8,9,20],[6,18,38],[0,36,47],[2,45,11],[29,26,15],[27,44,24],[33,53,42],[35,17,51]];
const CC = [[0,1,2],[0,2,4],[0,4,5],[0,5,1],[3,2,1],[3,4,2],[3,5,4],[3,1,5]];
const EF = [[5,10],[7,19],[3,37],[1,46],[32,16],[28,25],[30,43],[34,52],[23,12],[21,41],[50,39],[48,14]];
const EC = [[0,1],[0,2],[0,4],[0,5],[3,1],[3,2],[3,4],[3,5],[2,1],[2,4],[5,4],[5,1]];
const FN = 'URFDLB';
function fromFacelets(s) {
  const fl = []; for (let i = 0; i < 54; i++) fl[i] = FN.indexOf(s[i]);
  const cp = [], co = [], ep = [], eo = [];
  for (let i = 0; i < 8; i++) {
    const a = fl[CF[i][0]], b = fl[CF[i][1]], c = fl[CF[i][2]];
    for (let j = 0; j < 8; j++) { const t = CC[j];
      if ((t[0] === a || t[0] === b || t[0] === c) && (t[1] === a || t[1] === b || t[1] === c) && (t[2] === a || t[2] === b || t[2] === c)) {
        cp[i] = j; co[i] = (a === 0 || a === 3) ? 0 : (b === 0 || b === 3) ? 1 : 2; break; } }
  }
  for (let i = 0; i < 12; i++) {
    const a = fl[EF[i][0]], b = fl[EF[i][1]];
    for (let j = 0; j < 12; j++) { const t = EC[j];
      if ((t[0] === a && t[1] === b) || (t[0] === b && t[1] === a)) { ep[i] = j; eo[i] = a === t[0] ? 0 : 1; break; } }
  }
  return [cp, co, ep, eo];
}
function invCube(c) {
  const cp = [], co = [], ep = [], eo = [];
  for (let i = 0; i < 8; i++) { cp[c[0][i]] = i; co[c[0][i]] = (3 - c[1][i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[c[2][i]] = i; eo[c[2][i]] = c[3][i]; }
  return [cp, co, ep, eo];
}

// Coordinates.
const CNK = []; for (let n = 0; n < 13; n++) { CNK[n] = [1]; for (let k = 1; k <= n; k++) CNK[n][k] = (CNK[n - 1][k - 1] || 0) + (CNK[n - 1][k] || 0); }
const cnk = (n, k) => (k < 0 || k > n ? 0 : CNK[n][k]);
function twistOf(co) { let t = 0; for (let i = 0; i < 7; i++) t = t * 3 + co[i]; return t; }
function flipOf(eo) { let t = 0; for (let i = 0; i < 11; i++) t = t * 2 + eo[i]; return t; }
function sliceOf(ep) {
  let a = -1, b = -1, c = -1, d = -1;
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) { if (a < 0) a = i; else if (b < 0) b = i; else if (c < 0) c = i; else d = i; }
  return cnk(a, 1) + cnk(b, 2) + cnk(c, 3) + cnk(d, 4);
}
function permOf(a) {
  const n = a.length; let idx = 0;
  for (let i = 0; i < n; i++) { let c = 0; for (let j = i + 1; j < n; j++) if (a[j] < a[i]) c++; idx = idx * (n - i) + c; }
  return idx;
}
function permDec(idx, n) {
  const a = new Array(n), used = new Array(n).fill(0);
  const fact = [1]; for (let i = 1; i <= n; i++) fact[i] = fact[i - 1] * i;
  for (let i = 0; i < n; i++) { const f = fact[n - 1 - i]; let c = (idx / f) | 0; idx -= c * f;
    let v = -1; for (let j = 0; j < n; j++) if (!used[j]) { if (c === 0) { v = j; break; } c--; }
    a[i] = v; used[v] = 1; }
  return a;
}

// Move tables, generated from the cubie moves.
function moveTable(size, decode, apply, encode, moves) {
  const t = new Uint16Array(size * moves.length);
  for (let s = 0; s < size; s++) { const base = decode(s);
    for (let k = 0; k < moves.length; k++) t[s * moves.length + k] = encode(apply(base, MV[moves[k]])); }
  return t;
}
const ALL18 = [...Array(18).keys()];
const TW = moveTable(2187, s => { const co = []; let x = s, sum = 0;
    for (let i = 6; i >= 0; i--) { co[i] = x % 3; x = (x / 3) | 0; sum += co[i]; } co[7] = (3 - sum % 3) % 3;
    return [ID[0], co, ID[2], ID[3]]; },
  (c, m) => mul(c, m), c => twistOf(c[1]), ALL18);
const FL = moveTable(2048, s => { const eo = []; let x = s, sum = 0;
    for (let i = 10; i >= 0; i--) { eo[i] = x % 2; x = (x / 2) | 0; sum += eo[i]; } eo[11] = sum % 2;
    return [ID[0], ID[1], ID[2], eo]; },
  (c, m) => mul(c, m), c => flipOf(c[3]), ALL18);
const SL = moveTable(495, s => { const ep = new Array(12); let idx = s; const pos = [];
    for (let k = 4; k >= 1; k--) { let p = k - 1; while (cnk(p + 1, k) <= idx) p++; pos[k - 1] = p; idx -= cnk(p, k); }
    let u = 0; for (let i = 0; i < 12; i++) ep[i] = pos.includes(i) ? 8 + pos.indexOf(i) : u++;
    return [ID[0], ID[1], ep, ID[3]]; },
  (c, m) => mul(c, m), c => sliceOf(c[2]), ALL18);
const CP18 = moveTable(40320, s => [permDec(s, 8), ID[1], ID[2], ID[3]],
  (c, m) => mul(c, m), c => permOf(c[0]), ALL18);
const CP2 = new Uint16Array(40320 * 10);
for (let cp = 0; cp < 40320; cp++) for (let k = 0; k < 10; k++) CP2[cp * 10 + k] = CP18[cp * 18 + P2M[k]];
const EP2 = moveTable(40320, s => { const p = permDec(s, 8); return [ID[0], ID[1], [...p, 8, 9, 10, 11], ID[3]]; },
  (c, m) => mul(c, m), c => permOf(c[2].slice(0, 8)), P2M);
const SP2 = moveTable(24, s => { const p = permDec(s, 4); return [ID[0], ID[1], [0,1,2,3,4,5,6,7, p[0] + 8, p[1] + 8, p[2] + 8, p[3] + 8], ID[3]]; },
  (c, m) => mul(c, m), c => permOf(c[2].slice(8).map(x => x - 8)), P2M);

// Pruning tables by breadth-first search over coordinate pairs.
function prunePair(nA, nB, tA, tB, nm, sA, sB, cap) {
  const dist = new Uint8Array(nA * nB).fill(255);
  const sT = new Int32Array(nA * nm);
  for (let i = 0; i < sT.length; i++) sT[i] = tA[i] * nB;
  dist[sA * nB + sB] = 0;
  const maxD = cap || 30;
  for (let d = 0; d < maxD; d++) {
    let any = 0;
    for (let cur = 0; cur < dist.length; cur++) {
      if (dist[cur] !== d) continue;
      any = 1;
      const a = (cur / nB) | 0, b = cur - a * nB, a18 = a * nm, b18 = b * nm;
      for (let k = 0; k < nm; k++) { const ni = sT[a18 + k] + tB[b18 + k];
        if (dist[ni] === 255) dist[ni] = d + 1; } }
    if (!any) break; }
  if (cap) for (let i = 0; i < dist.length; i++) if (dist[i] === 255) dist[i] = cap + 1;
  return dist;
}
function pruneOne(n, t, nm) {
  const dist = new Uint8Array(n).fill(255);
  const q = new Int32Array(n); let qh = 0, qt = 0;
  dist[0] = 0; q[qt++] = 0;
  while (qh < qt) { const cur = q[qh++], d = dist[cur] + 1;
    for (let k = 0; k < nm; k++) { const ni = t[cur * nm + k];
      if (dist[ni] === 255) { dist[ni] = d; q[qt++] = ni; } } }
  return dist;
}
const TS = prunePair(2187, 495, TW, SL, 18, 0, 494);
const FS = prunePair(2048, 495, FL, SL, 18, 0, 494);
const TF = prunePair(2187, 2048, TW, FL, 18, 0, 0);
// Slice-order coordinate: slice combination plus the order of the four slice edges by
// position. Closed under all moves, unlike the phase-2 slice permutation.
function sliceOrderOf(ep) {
  const p = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) p.push(i);
  return sliceOf(ep) * 24 + permOf(p.map(i => ep[i] - 8));
}
const POP8 = new Uint8Array(256);
for (let i = 1; i < 256; i++) POP8[i] = POP8[i >> 1] + (i & 1);
// UD-edge permutation coordinate: the UD cubies in position order (valid for every
// state, and closed under G1 moves and UD-axis symmetries).
function epUDOf(ea) { let idx = 0, seen = 0, k = 0;
  for (let i = 0; i < 12; i++) { const v = ea[i]; if (v >= 8) continue;
    idx = idx * (8 - k) + v - POP8[seen & ((1 << v) - 1)];
    seen |= 1 << v; k++; }
  return idx; }
const SO = moveTable(11880, s => { const comb = (s / 24) | 0, ord = permDec(s % 24, 4);
    const ep = new Array(12); let idx = comb; const pos = [];
    for (let k = 4; k >= 1; k--) { let p = k - 1; while (cnk(p + 1, k) <= idx) p++; pos[k - 1] = p; idx -= cnk(p, k); }
    let u = 0; for (let i = 0; i < 12; i++) ep[i] = pos.includes(i) ? 8 + ord[pos.indexOf(i)] : u++;
    return [ID[0], ID[1], ep, ID[3]]; },
  (c, m) => mul(c, m), c => sliceOrderOf(c[2]), ALL18);
const packNib = a => { const o = new Uint8Array((a.length + 1) >> 1);
  for (let i = 0; i < a.length; i++) o[i >> 1] |= a[i] << ((i & 1) * 4); return o; };
let EDGED = prunePair(2048, 11880, FL, SO, 18, 0, 11856, 12);
const EDGEDP = packNib(EDGED); EDGED = null;
const edged = (fl, so) => { const i = fl * 11880 + so; return (EDGEDP[i >> 1] >> ((i & 1) * 4)) & 15; };
// The 16 symmetries preserving the UD axis, as facelet permutations with colour
// relabelling (from the signed axis permutations that keep the y axis). Coordinate
// symmetry tables are derived by transforming decoded cubies through them.
function toFacelets(c) {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FN[i];
  for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CF[i][(n + c[1][i]) % 3]] = FN[CC[c[0][i]][n]];
  for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EF[i][(n + c[3][i]) % 2]] = FN[EC[c[2][i]][n]];
  return out.join('');
}
const SYMS = (() => {
  const NORM = [[0,1,0],[1,0,0],[0,0,1],[0,-1,0],[-1,0,0],[0,0,-1]];
  const posOf = (f, r, c) => { const u = c - 1, v = 1 - r;
    return f === 0 ? [u,1,-v] : f === 3 ? [u,-1,v] : f === 2 ? [u,v,1] : f === 5 ? [-u,v,-1] : f === 1 ? [1,v,-u] : [-1,v,u]; };
  const FPOS = [], FNOR = [];
  for (let f = 0; f < 6; f++) for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) { FPOS.push(posOf(f, r, c)); FNOR.push(NORM[f]); }
  const idx = new Map();
  FPOS.forEach((p, i) => idx.set(p.join(',') + '|' + FNOR[i].join(','), i));
  const out = [];
  for (const perm of [[0,1,2],[2,1,0]]) for (let sgn = 0; sgn < 8; sgn++) {
    const s = [(sgn & 1) ? -1 : 1, (sgn & 2) ? -1 : 1, (sgn & 4) ? -1 : 1];
    const S = p => [s[0] * p[perm[0]], s[1] * p[perm[1]], s[2] * p[perm[2]]];
    const fp = new Array(54);
    for (let i = 0; i < 54; i++) fp[idx.get(S(FPOS[i]).join(',') + '|' + S(FNOR[i]).join(','))] = i;
    const rel = [];
    for (let f = 0; f < 6; f++) for (let f2 = 0; f2 < 6; f2++)
      if (S(NORM[f]).join(',') === NORM[f2].join(',')) rel[f] = f2;
    const destOf = new Array(54); fp.forEach((src, dest) => destOf[src] = dest);
    const cpos = [];
    for (let i = 0; i < 8; i++) { const d = destOf[CF[i][0]];
      for (let j = 0; j < 8; j++) if (CF[j].includes(d)) cpos[i] = j; }
    out.push({ fp, rel, cpos }); }
  return out;
})();
function symCube(c, s) {
  const fl = toFacelets(c), o = SYMS[s], out = new Array(54);
  for (let d = 0; d < 54; d++) out[d] = FN[o.rel[FN.indexOf(fl[o.fp[d]])]];
  return fromFacelets(out.join(''));
}
// Edge position permutation and cubie relabeling per symmetry, from the facelet
// symmetry: ep'[j] = rel[ep[pos[j]]]. pos[j] is the edge position whose cubie lands
// at j; rel[c] is the cubie whose colours are the relabelled colours of cubie c.
const symPos = [], symRel = [], symInv = new Int32Array(16), conjMove = [];
for (let s = 0; s < 16; s++) {
  const o = SYMS[s], pos = new Int32Array(12), rel = new Int32Array(12);
  const destOf = new Array(54); o.fp.forEach((src, dest) => destOf[src] = dest);
  for (let i = 0; i < 12; i++) { const d = destOf[EF[i][0]];
    for (let j = 0; j < 12; j++) if (EF[j].includes(d)) pos[j] = i; }
  for (let c = 0; c < 12; c++) {
    const a = o.rel[EC[c][0]], b = o.rel[EC[c][1]];
    for (let c2 = 0; c2 < 12; c2++)
      if ((EC[c2][0] === a && EC[c2][1] === b) || (EC[c2][0] === b && EC[c2][1] === a)) rel[c] = c2; }
  symPos.push(pos); symRel.push(rel);
}
let genericCube = ID;
for (const m of [0, 4, 8, 13, 2, 16, 5, 11, 9, 3]) genericCube = mul(genericCube, MV[m]);
for (let s = 0; s < 16; s++) for (let t = 0; t < 16; t++) {
  const c = symCube(symCube(genericCube, s), t);
  if (c.every((arr, i) => arr.every((v, j) => v === genericCube[i][j]))) symInv[s] = t; }
for (let s = 0; s < 16; s++) { const cm = new Int32Array(18);
  for (let m = 0; m < 18; m++) { const c = symCube(MV[m], symInv[s]);
    for (let m2 = 0; m2 < 18; m2++)
      if (c[0].every((v, i) => v === MV[m2][0][i]) && c[1].every((v, i) => v === MV[m2][1][i]) &&
          c[2].every((v, i) => v === MV[m2][2][i]) && c[3].every((v, i) => v === MV[m2][3][i])) { cm[m] = m2; break; } }
  conjMove.push(cm); }
// Symmetry composition: symComp[a][b] = index of sigma_a after sigma_b.
const symComp = new Int32Array(16 * 16);
for (let a = 0; a < 16; a++) for (let b = 0; b < 16; b++) {
  const c = symCube(symCube(genericCube, b), a);
  for (let t = 0; t < 16; t++)
    if (symCube(genericCube, t).every((arr, i) => arr.every((v, j) => v === c[i][j]))) { symComp[a * 16 + b] = t; break; } }
const cpSym = new Uint16Array(16 * 40320);
for (let s = 0; s < 16; s++) { const cpos = SYMS[s].cpos;
  for (let cp = 0; cp < 40320; cp++) { const a = permDec(cp, 8), b = new Array(8);
    for (let i = 0; i < 8; i++) b[cpos[i]] = cpos[a[i]];
    cpSym[s * 40320 + cp] = permOf(b); } }
function coordSym(size, decode, encode) {
  const t = new Uint16Array(16 * size);
  for (let s = 0; s < 16; s++) for (let v = 0; v < size; v++) t[s * size + v] = encode(symCube(decode(v), s));
  return t;
}
const twSym = coordSym(2187, v => { const co = []; let x = v, sum = 0;
    for (let i = 6; i >= 0; i--) { co[i] = x % 3; x = (x / 3) | 0; sum += co[i]; } co[7] = (3 - sum % 3) % 3;
    return [ID[0], co, ID[2], ID[3]]; }, c => twistOf(c[1]));
const flSym = coordSym(2048, v => { const eo = []; let x = v, sum = 0;
    for (let i = 10; i >= 0; i--) { eo[i] = x % 2; x = (x / 2) | 0; sum += eo[i]; } eo[11] = sum % 2;
    return [ID[0], ID[1], ID[2], eo]; }, c => flipOf(c[3]));
const soSym = new Uint16Array(16 * 11880);
{ const ep = new Array(12), ep2 = new Array(12);
  for (let s = 0; s < 16; s++) { const pos = symPos[s], rel = symRel[s];
    for (let v = 0; v < 11880; v++) { const comb = (v / 24) | 0, ord = permDec(v % 24, 4);
      let idx = comb; const pp = [];
      for (let k = 4; k >= 1; k--) { let x = k - 1; while (cnk(x + 1, k) <= idx) x++; pp[k - 1] = x; idx -= cnk(x, k); }
      let u = 0; for (let i = 0; i < 12; i++) ep[i] = pp.includes(i) ? 8 + ord[pp.indexOf(i)] : u++;
      for (let i = 0; i < 12; i++) ep2[i] = rel[ep[pos[i]]];
      soSym[s * 11880 + v] = sliceOrderOf(ep2); } } }
const slSym = new Uint16Array(16 * 495);
for (let s = 0; s < 16; s++) for (let v = 0; v < 495; v++) slSym[s * 495 + v] = (soSym[s * 11880 + v * 24] / 24) | 0;
// Edge-orientation change under a symmetry: eo'[j] = eo[pos[j]] XOR flipDelta[s][j][ep[pos[j]]].
// (The flip coordinate alone is not closed under the x/z-swap symmetries, because the
// orientation convention for slice edges depends on the cubie; the per-cubie delta
// table makes the transformed flip computable from (flip, ep).)
const flipDelta = new Uint8Array(16 * 12 * 12);
for (let s = 0; s < 16; s++) { const pos = symPos[s];
  for (let j = 0; j < 12; j++) for (let c = 0; c < 12; c++) {
    const ep = [0,1,2,3,4,5,6,7,8,9,10,11]; const t = ep[pos[j]]; ep[pos[j]] = c; ep[c] = t;
    const cp = [1,0,2,3,4,5,6,7];
    flipDelta[(s * 12 + j) * 12 + c] = symCube([cp, ID[1], ep, ID[3]], s)[3][j]; } }
const flipBitPerm = new Uint16Array(16 * 2048);
for (let s = 0; s < 16; s++) { const pos = symPos[s];
  for (let fl = 0; fl < 2048; fl++) {
    let out = 0;
    for (let j = 0; j < 11; j++) { const pj = pos[j]; out |= (pj < 11 ? (fl >> (10 - pj)) & 1 : (fl.toString(2).split('1').length - 1) % 2) << (10 - j); }
    flipBitPerm[s * 2048 + fl] = out; } }
function flipImage(s, fl, ep) {
  const pos = symPos[s], base = s * 144;
  let dm = 0;
  for (let j = 0; j < 11; j++) dm |= flipDelta[base + j * 12 + ep[pos[j]]] << (10 - j);
  return flipBitPerm[s * 2048 + fl] ^ dm;
}

// Corner-permutation symmetry classes: canonical representative and the symmetry reaching it.
const cpClass = new Uint16Array(40320), cpSymIdx = new Uint8Array(40320), classRep = [];
{
  const seen = new Map();
  for (let cp = 0; cp < 40320; cp++) {
    let best = cp, bs = 0;
    for (let s = 1; s < 16; s++) { const img = cpSym[s * 40320 + cp]; if (img < best) { best = img; bs = s; } }
    cpSymIdx[cp] = bs;
    if (!seen.has(best)) { seen.set(best, classRep.length); classRep.push(best); }
    cpClass[cp] = seen.get(best); }
}
const NCLASS = classRep.length;
const cpChildClass = new Uint16Array(40320 * 18), cpChildSym = new Uint8Array(40320 * 18);
for (let i = 0; i < 40320 * 18; i++) { cpChildClass[i] = cpClass[CP18[i]]; cpChildSym[i] = cpSymIdx[CP18[i]]; }
// Joint canonicalization of (cornerPerm, second coordinate): the canonical symmetry
// minimizes the corner image first, then the second coordinate's image. (Minimizing
// the corner image alone is ambiguous when the corner permutation has a nontrivial
// stabilizer, which would split orbits and corrupt the BFS distances.)
const cpMinMask = new Int32Array(40320), cpCanonSym = new Int8Array(40320);
for (let cp = 0; cp < 40320; cp++) { let mn = 99999, mask = 0, bs = 0;
  for (let s = 0; s < 16; s++) { const v = cpSym[s * 40320 + cp];
    if (v < mn) { mn = v; mask = 1 << s; bs = s; } else if (v === mn) mask |= 1 << s; }
  cpMinMask[cp] = mask; cpCanonSym[cp] = (mask & (mask - 1)) === 0 ? bs : -1; }
const cpMaskIdx = new Int16Array(40320);
const cs2Tables = (() => {
  // Only multi-symmetry masks need tables (single-symmetry masks take the fast path).
  const masks = [...new Set(cpMinMask)].filter(m => (m & (m - 1)) !== 0);
  const idxOf = new Map(masks.map((m, i) => [m, i]));
  for (let cp = 0; cp < 40320; cp++) cpMaskIdx[cp] = idxOf.get(cpMinMask[cp]) ?? 0;
  const mk = (symB, nB) => {
    const t = new Int8Array(masks.length * nB);
    for (let mi = 0; mi < masks.length; mi++) {
      const bits = [];
      for (let s = 0; s < 16; s++) if (masks[mi] & (1 << s)) bits.push(s);
      for (let b = 0; b < nB; b++) { let bs = bits[0], bv = symB[bits[0] * nB + b];
        for (let bi = 1; bi < bits.length; bi++) { const v = symB[bits[bi] * nB + b]; if (v < bv) { bv = v; bs = bits[bi]; } }
        t[mi * nB + b] = bs; } }
    return t; };
  return { SO: mk(soSym, 11880), TW: mk(twSym, 2187) };
})();
function canonSym2(cp, b, symB, nB) {
  const fast = cpCanonSym[cp];
  if (fast >= 0) return fast;
  return (nB === 11880 ? cs2Tables.SO : cs2Tables.TW)[cpMaskIdx[cp] * nB + b];
}
// Dial BFS over joint-canonical (corner class, second coordinate) states with seeded
// terminal distances; transitions canonicalize each child jointly.
function jointPDB(nB, tB, symB, cap, seed) {
  const N = NCLASS * nB;
  const dist = new Uint8Array(N).fill(255);
  const seedBuckets = Array.from({ length: cap + 1 }, () => []);
  const push = (d, v) => { if (d <= cap) seedBuckets[d].push(v); };
  seed(dist, push);
  const childBase = new Int32Array(40320 * 18), childSymFast = new Int8Array(40320 * 18);
  for (let i = 0; i < 40320 * 18; i++) { const cp2 = CP18[i]; childBase[i] = cpClass[cp2] * nB; childSymFast[i] = cpCanonSym[cp2]; }
  const symChild = new Uint16Array(16 * nB * 18);
  for (let s = 0; s < 16; s++) for (let b = 0; b < nB; b++) for (let k = 0; k < 18; k++)
    symChild[(s * nB + b) * 18 + k] = symB[s * nB + tB[b * 18 + k]];
  // Level-synchronous BFS in frontier chunks: children are generated into a fixed
  // buffer and deduped through dist itself, so peak memory stays bounded.
  const CH = 400000;
  const child = new Uint32Array(CH * 18);
  let frontier = new Uint32Array(0);
  for (let d = 0; d <= cap; d++) {
    const sb = seedBuckets[d];
    if (sb.length) {
      const nf = new Uint32Array(frontier.length + sb.length);
      nf.set(frontier); nf.set(sb, frontier.length);
      frontier = nf; }
    if (!frontier.length) continue;
    let next = new Uint32Array(1 << 20), nn = 0;
    for (let s0 = 0; s0 < frontier.length; s0 += CH) {
      const n = Math.min(CH, frontier.length - s0);
      let cn = 0;
      for (let fi = 0; fi < n; fi++) {
        const cur = frontier[s0 + fi];
        if (dist[cur] !== d) continue;
        const cid = (cur / nB) | 0, b = cur - cid * nB;
        const a18 = classRep[cid] * 18, b18 = b * 18;
        for (let k = 0; k < 18; k++) {
          const ak = a18 + k;
          const fs = childSymFast[ak];
          child[cn++] = fs >= 0 ? childBase[ak] + symChild[(fs * nB + b) * 18 + k]
            : childBase[ak] + symB[canonSym2(CP18[ak], tB[b18 + k], symB, nB) * nB + tB[b18 + k]]; } }
      for (let i = 0; i < cn; i++) { const ni = child[i];
        if (dist[ni] > d + 1) { dist[ni] = d + 1;
          if (d < cap) { if (nn >= next.length) { const nx = new Uint32Array(next.length * 2); nx.set(next); next = nx; } next[nn++] = ni; } } } }
    frontier = next.subarray(0, nn); }
  for (let i = 0; i < N; i++) if (dist[i] > cap) dist[i] = cap + 1;
  return dist;
}
// Exact projection distances over (corner class, conjugated second coordinate), by BFS.
function classPDB(nB, tB, symB, cap) {
  const dist = new Uint8Array(NCLASS * nB).fill(255);
  const q = new Int32Array(NCLASS * nB); let qh = 0, qt = 0;
  dist[0] = 0; q[qt++] = 0;
  const scaled = new Int32Array(40320 * 18);
  for (let i = 0; i < scaled.length; i++) scaled[i] = cpChildClass[i] * nB;
  while (qh < qt) { const cur = q[qh++], cid = (cur / nB) | 0, b = cur % nB, d = dist[cur] + 1;
    if (cap && d > cap) continue;
    const cp = classRep[cid], a18 = cp * 18, b18 = b * 18;
    for (let k = 0; k < 18; k++) {
      const ni = scaled[a18 + k] + symB[cpChildSym[a18 + k] * nB + tB[b18 + k]];
      if (dist[ni] === 255) { dist[ni] = d; q[qt++] = ni; } } }
  if (cap) for (let i = 0; i < dist.length; i++) if (dist[i] === 255) dist[i] = cap + 1;
  return dist;
}
const CP2D = pruneOne(40320, CP2, 10);
const CS = prunePair(40320, 24, CP2, SP2, 10, 0, 0);
const ES = prunePair(40320, 24, EP2, SP2, 10, 0, 0);
// Edge-permutation decode tables: from sliceOrder (combination + slice permutation)
// and the UD-edge permutation back to the full 12-edge permutation.
const combPos = new Uint8Array(495 * 4), spPerm = new Uint8Array(24 * 4), euPerm = new Uint8Array(40320 * 8);
for (let comb = 0; comb < 495; comb++) { let idx = comb;
  for (let k = 4; k >= 1; k--) { let pp = k - 1; while (cnk(pp + 1, k) <= idx) pp++; combPos[comb * 4 + k - 1] = pp; idx -= cnk(pp, k); } }
function decodePerm(idx, n, out, off) {
  const avail = [0, 1, 2, 3, 4, 5, 6, 7];
  for (let i = 0; i < n; i++) { let f = 1; for (let k = 2; k <= n - 1 - i; k++) f *= k;
    const d = (idx / f) | 0; idx -= d * f; out[off + i] = avail[d]; avail.splice(d, 1); }
}
for (let sp = 0; sp < 24; sp++) decodePerm(sp, 4, spPerm, sp * 4);
for (let eu = 0; eu < 40320; eu++) decodePerm(eu, 8, euPerm, eu * 8);
// Fast flip image: the per-cubie symmetry delta depends only on whether the
// cubie at each position is a slice cubie, so the delta mask is a function of
// (symmetry, slice combination) alone.
const dmComb = new Uint16Array(16 * 495);
for (let s = 0; s < 16; s++) {
  const pos = symPos[s];
  for (let comb = 0; comb < 495; comb++) {
    let dm = 0;
    for (let j = 0; j < 11; j++) {
      const pj = pos[j];
      let isSlice = false;
      for (let x = 0; x < 4; x++) if (combPos[comb * 4 + x] === pj) isSlice = true;
      dm |= flipDelta[(s * 12 + j) * 12 + (isSlice ? 8 : 0)] << (10 - j);
    }
    dmComb[s * 495 + comb] = dm;
  }
}
function flipImageF(s, fl, so, eu) {
  return flipBitPerm[s * 2048 + fl] ^ dmComb[s * 495 + ((so / 24) | 0)];
}
function epFrom(so, eu, out) {
  const comb = (so / 24) | 0, sp = so - comb * 24;
  let si = 0, ui = 0;
  for (let i = 0; i < 12; i++)
    if (si < 4 && combPos[comb * 4 + si] === i) out[i] = 8 + spPerm[sp * 4 + si++];
    else out[i] = euPerm[eu * 8 + ui++];
}
// euImage(s; eu, comb): UD-edge permutation of a state with this (eu, comb) after
// symmetry s. The transformed UD sequence is [rel[euPerm[eu][r]] for r in RS[s][comb]],
// where RS lists, in transformed position order, the ranks (among UD-cubie positions)
// of the pre-symmetry positions holding UD cubies.
const RS = new Uint8Array(16 * 495 * 8);
for (let s = 0; s < 16; s++) for (let comb = 0; comb < 495; comb++) {
  const pos = symPos[s], rank = new Int32Array(12).fill(-1);
  let r = 0;
  for (let i = 0; i < 12; i++) if (!combPos.slice(comb * 4, comb * 4 + 4).includes(i)) rank[i] = r++;
  let k = 0;
  for (let j = 0; j < 12; j++) if (rank[pos[j]] >= 0) RS[(s * 495 + comb) * 8 + k++] = rank[pos[j]];
}
const euScr = new Int32Array(8);
function permOf8(a) {
  let idx = 0, seen = 0;
  for (let k = 0; k < 8; k++) { const v = a[k];
    idx = idx * (8 - k) + v - POP8[seen & ((1 << v) - 1)];
    seen |= 1 << v; }
  return idx;
}
function euImage(s, eu, comb) {
  const rel = symRel[s], base = (s * 495 + comb) * 8, eb = eu * 8;
  for (let k = 0; k < 8; k++) euScr[k] = rel[euPerm[eb + RS[base + k]]];
  return permOf8(euScr);
}
// euTrans(eu, comb, m): UD-edge permutation after move m. Same rank trick with the
// move's edge permutation: RT[comb][m] = ranks of pre-move positions whose cubies are
// UD cubies after the move, in post-move UD position order.
const RT = new Uint8Array(495 * 18 * 8);
for (let comb = 0; comb < 495; comb++) {
  const rank = new Int32Array(12).fill(-1);
  let r = 0;
  for (let i = 0; i < 12; i++) if (!combPos.slice(comb * 4, comb * 4 + 4).includes(i)) rank[i] = r++;
  for (let m = 0; m < 18; m++) {
    const mep = MV[m][2];
    const ncomb = SL[comb * 18 + m];
    const sliceAfter = combPos.slice(ncomb * 4, ncomb * 4 + 4);
    let k = 0;
    for (let j = 0; j < 12; j++) if (!sliceAfter.includes(j)) RT[(comb * 18 + m) * 8 + k++] = rank[mep[j]];
  }
}
// UD-edge transitions for the 18 moves at one (eu, comb), computed on demand:
// caching full 495x18 rows per eu would cost hundreds of MB over a run.
const euRowScr = new Uint16Array(18);
function euTransRow(eu, comb) {
  for (let m = 0; m < 18; m++) euRowScr[m] = euTrans(eu, comb, m);
  return euRowScr;
}
function euTrans(eu, comb, m) {
  const base = (comb * 18 + m) * 8, eb = eu * 8;
  for (let k = 0; k < 8; k++) euScr[k] = euPerm[eb + RT[base + k]];
  return permOf8(euScr);
}
// F4-style bound over (corner, twist): min over phase-1 completions of
// (moves + exact corner terminal cost at the leaf), by joint-canonical BFS.
let F4TW = jointPDB(2187, TW, twSym, 13, (dist, push) => {
  for (let cid = 0; cid < NCLASS; cid++) { const d = CP2D[classRep[cid]];
    dist[cid * 2187] = Math.min(d, 15); if (d <= 14) push(d, cid * 2187); } });
const cpBaseTW = new Int32Array(40320), cpSymRowTW = new Int32Array(40320);
for (let cp = 0; cp < 40320; cp++) { cpBaseTW[cp] = cpClass[cp] * 2187; cpSymRowTW[cp] = cpSymIdx[cp] * 2187; }
const F4TWP = packNib(F4TW); F4TW = null;
const cornerD = (cp, tw) => { const i = cpBaseTW[cp] + twSym[canonSym2(cp, tw, twSym, 2187) * 2187 + tw];
  return (F4TWP[i >> 1] >> ((i & 1) * 4)) & 15; };

// F4(cp, sliceOrder): exact min over phase-1 completions of (phase-1 moves +
// phase-2 (corner,slice) projection distance at the leaf), by multi-source BFS over
// (corner class, conjugated sliceOrder) with terminal cost CS at slice-combination
// 494 states. A phase-2-aware lower bound with per-move decrease at most 1.
let F4 = jointPDB(11880, SO, soSym, 6, (dist, push) => {
  for (let cid = 0; cid < NCLASS; cid++) { const cp = classRep[cid];
    for (let sp = 0; sp < 24; sp++) { const b = 11856 + sp;
      if (soSym[canonSym2(cp, b, soSym, 11880) * 11880 + b] !== b) continue;
      const d = CS[cp * 24 + sp];
      dist[cid * 11880 + b] = Math.min(d, 8);
      if (d <= 7) push(d, cid * 11880 + b); } }
});
const cpBaseSO = new Int32Array(40320), cpSymRowSO = new Int32Array(40320);
for (let cp = 0; cp < 40320; cp++) { cpBaseSO[cp] = cpClass[cp] * 11880; cpSymRowSO[cp] = cpSymIdx[cp] * 11880; }
const F4P = packNib(F4); F4 = null;
const f4 = (cp, so) => { const i = cpBaseSO[cp] + soSym[canonSym2(cp, so, soSym, 11880) * 11880 + so];
  return (F4P[i >> 1] >> ((i & 1) * 4)) & 15; };
const CPD = pruneOne(40320, CP18, 18);
const h1 = (tw, fl, sl) => Math.max(TS[tw * 495 + sl], FS[fl * 495 + sl], TF[tw * 2048 + fl]);
const h2 = (cp, ep, sp) => Math.max(CS[cp * 24 + sp], ES[ep * 24 + sp]);
// Exact G1 distances near solved, tabulated by breadth-first search over
// (cornerPerm, edgePerm, slicePerm) keys: phase 2 then needs only a short search
// to reach a state whose exact distance is tabulated.
const G1BALL = (() => {
  const DEPTH = 7, CHUNK = 300000;
  let keys = new Float64Array([0]), dists = new Uint8Array([0]);
  let frontier = keys;
  // Merge two sorted key arrays, dropping duplicates of `b` already in `a`.
  const mergeFresh = (a, b) => {
    const out = new Float64Array(a.length + b.length);
    let x = 0, y = 0, w = 0, prev = -1;
    while (x < a.length && y < b.length) {
      if (a[x] < b[y]) out[w++] = a[x++];
      else if (a[x] > b[y]) { if (b[y] !== prev) { out[w++] = b[y]; prev = b[y]; } y++; }
      else { out[w++] = a[x++]; prev = b[y]; y++; } }
    while (x < a.length) out[w++] = a[x++];
    while (y < b.length) { if (b[y] !== prev) { out[w++] = b[y]; prev = b[y]; } y++; }
    return out.subarray(0, w);
  };
  for (let d = 1; d <= DEPTH; d++) {
    // Expand the frontier in chunks so the child array stays small; each chunk's
    // fresh keys are merged into the level set (sorted, deduped against all keys).
    let level = new Float64Array(0);
    for (let s0 = 0; s0 < frontier.length; s0 += CHUNK) {
      const n = Math.min(CHUNK, frontier.length - s0);
      const child = new Float64Array(n * 10);
      for (let i = 0; i < n; i++) {
        const k = frontier[s0 + i], sp = k % 24, t = (k - sp) / 24, ep = t % 40320, cp = (t - ep) / 40320;
        for (let m = 0; m < 10; m++)
          child[i * 10 + m] = (CP2[cp * 10 + m] * 40320 + EP2[ep * 10 + m]) * 24 + SP2[sp * 10 + m]; }
      child.sort();
      // fresh = child keys not already in keys (both sorted, child deduped on the fly)
      const fresh = [];
      let si = 0, prev = -1;
      for (let i = 0; i < child.length; i++) {
        const k = child[i];
        if (k === prev) continue;
        prev = k;
        while (si < keys.length && keys[si] < k) si++;
        if (si < keys.length && keys[si] === k) continue;
        fresh.push(k); }
      level = mergeFresh(level, Float64Array.from(fresh));
    }
    frontier = level;
    const nk = new Float64Array(keys.length + level.length);
    const nd = new Uint8Array(nk.length);
    let a = 0, b = 0, w = 0;
    while (a < keys.length && b < level.length)
      if (keys[a] < level[b]) { nk[w] = keys[a]; nd[w] = dists[a]; a++; w++; }
      else { nk[w] = level[b]; nd[w] = d; b++; w++; }
    while (a < keys.length) { nk[w] = keys[a]; nd[w] = dists[a]; a++; w++; }
    while (b < level.length) { nk[w] = level[b]; nd[w] = d; b++; w++; }
    keys = nk; dists = nd; }
  return { keys, dists, depth: DEPTH };
})();
function g1dist(cp, ep, sp) {
  const k = (cp * 40320 + ep) * 24 + sp, a = G1BALL.keys;
  let lo = 0, hi = a.length - 1;
  while (lo <= hi) { const mid = (lo + hi) >> 1;
    if (a[mid] === k) return G1BALL.dists[mid];
    if (a[mid] < k) lo = mid + 1; else hi = mid - 1; }
  return -1;
}

// Phase 2: IDA* inside G1, guided by the exact-distance ball: a state in the ball is
// finished by greedy descent, and states outside it are at least ball-depth + 1 away.
const lb2 = (cp, ep, sp) => { const g = g1dist(cp, ep, sp); return g >= 0 ? g : Math.max(h2(cp, ep, sp), G1BALL.depth + 1); };
function descent2(cp, ep, sp, path, depth) {
  let d = g1dist(cp, ep, sp);
  while (d > 0) {
    for (let k = 0; k < 10; k++) {
      const ncp = CP2[cp * 10 + k], nep = EP2[ep * 10 + k], nsp = SP2[sp * 10 + k];
      if (g1dist(ncp, nep, nsp) === d - 1) { path[depth++] = P2M[k]; cp = ncp; ep = nep; sp = nsp; d--; break; } } }
  return depth;
}
const scr2 = Array.from({ length: 32 }, () => ({ k: new Int32Array(10), cp: new Int32Array(10), ep: new Int32Array(10), sp: new Int32Array(10), sc: new Int32Array(10), n: 0 }));
const TT2N = 1 << 20, TT2M = TT2N - 1;
const tt2K = new Float64Array(TT2N), tt2R = new Int32Array(TT2N);
function dfs2(cp, ep, sp, bound, path, depth, prevFace, ctr) {
  if (++ctr.n > ctr.cap) { ctr.abort = 1; return false; }
  const key2 = ((cp * 40320 + ep) * 24 + sp) * 8 + prevFace + 1;
  let h2i = (Math.imul(cp, 2654435761) ^ Math.imul(ep, 40503) ^ Math.imul(sp + prevFace * 32, 668265263)) & TT2M;
  for (let p = 0; p < 64 && tt2R[h2i] !== 0 && tt2K[h2i] !== key2; p++) h2i = (h2i + 1) & TT2M;
  if (tt2R[h2i] !== 0 && tt2K[h2i] === key2 && (tt2R[h2i] & 31) >= bound - depth) return false;
  const gd = g1dist(cp, ep, sp);
  if (gd >= 0) {
    if (depth + gd > bound) return false;
    ctr.depth = descent2(cp, ep, sp, path, depth); return true; }
  if (depth + Math.max(h2(cp, ep, sp), G1BALL.depth + 1) > bound) return false;
  const S = scr2[depth]; S.n = 0;
  for (let k = 0; k < 10; k++) { const f = FACE(P2M[k]);
    if (f === prevFace || (prevFace >= 0 && f % 3 === prevFace % 3 && f < prevFace)) continue;
    const ncp = CP2[cp * 10 + k], nep = EP2[ep * 10 + k], nsp = SP2[sp * 10 + k];
    const sc = h2(ncp, nep, nsp);
    if (depth + 1 + sc > bound) continue;
    let j = S.n - 1;
    while (j >= 0 && S.sc[j] > sc) { S.k[j+1]=S.k[j]; S.cp[j+1]=S.cp[j]; S.ep[j+1]=S.ep[j]; S.sp[j+1]=S.sp[j]; S.sc[j+1]=S.sc[j]; j--; }
    S.k[j+1]=k; S.cp[j+1]=ncp; S.ep[j+1]=nep; S.sp[j+1]=nsp; S.sc[j+1]=sc; S.n++; }
  for (let i = 0; i < S.n; i++) {
    path[depth] = P2M[S.k[i]];
    if (dfs2(S.cp[i], S.ep[i], S.sp[i], bound, path, depth + 1, FACE(P2M[S.k[i]]), ctr)) return true;
    if (ctr.abort) return false; }
  if (!ctr.abort) { tt2K[h2i] = key2; tt2R[h2i] = (bound - depth) | 32; }
  return false;
}
function solve2(cp, ep, sp, maxBound, ctr) {
  const path = [];
  const gd = g1dist(cp, ep, sp);
  if (gd >= 0) {
    if (gd > maxBound) return null;
    return path.slice(0, descent2(cp, ep, sp, path, 0)); }
  for (let b = Math.max(h2(cp, ep, sp), G1BALL.depth + 1); b <= maxBound; b++) {
    if (dfs2(cp, ep, sp, b, path, 0, -1, ctr)) return path.slice(0, ctr.depth);
    if (ctr.abort) return null; }
  return null;
}
// Optimal phase 2 with a shared cache: exact paths, and lower bounds from failed bounds.
function solve2c(cp, ep, sp, maxBound, ctr, cache) {
  const key = (cp * 40320 + ep) * 24 + sp;
  const hit = cache.get(key);
  if (hit) {
    if (hit.path) return hit.path.length <= maxBound ? hit.path : null;
    if (hit.lb > maxBound) return null; }
  const s = solve2(cp, ep, sp, maxBound, ctr);
  if (s) cache.set(key, { path: s });
  else if (!ctr.abort) cache.set(key, { lb: maxBound + 1 });
  return s;
}

const lbNode = (tw, fl, sl, cp, so, eu) => Math.max(h1(tw, fl, sl), p1d(tw, fl, sl), cornerD(cp, tw), f4(cp, so), edged(fl, so));
// Threshold form: stops as soon as the bound reaches thr (the exact value above
// thr is irrelevant to pruning), which skips the pricier components for most
// pruned children.
function lbNodeT(h1v, tw, fl, sl, cp, so, eu, thr) {
  let v = h1v;
  if (v >= thr) return v;
  const b = cornerD(cp, tw); if (b > v) { v = b; if (v >= thr) return v; }
  const a = f4(cp, so); if (a > v) { v = a; if (v >= thr) return v; }
  const c = edged(fl, so); if (c > v) v = c;
  return v;
}
function perm8(ea) { let idx = 0, seen = 0;
  for (let i = 0; i < 8; i++) { const v = ea[i];
    idx = idx * (8 - i) + v - POP8[seen & ((1 << v) - 1)];
    seen |= 1 << v; }
  return idx; }
function perm4s(ea) { let idx = 0;
  for (let i = 0; i < 4; i++) { let c = 0; const v = ea[8 + i];
    for (let j = i + 1; j < 4; j++) if (ea[8 + j] < v) c++;
    idx = idx * (4 - i) + c; }
  return idx; }
const scr = Array.from({ length: 32 }, () => ({ m: new Int32Array(18), tw: new Int32Array(18), fl: new Int32Array(18), sl: new Int32Array(18), cp: new Int32Array(18), so: new Int32Array(18), sc: new Int32Array(18), lb: new Int32Array(18), ord: new Int32Array(18), cs: new Int32Array(18), eu: new Int32Array(18), tmp: new Int32Array(18), cnt: new Int32Array(32), n: 0 }));
// Phase 1 search collecting G1 leaves at increasing depth; leaves are tried in order of
// depth + phase-2 lower bound, each with an optimal phase 2; shortest total wins.
function search1(cube, ctr, leafCap, lb, cache, best0 = 99, bStart = 0, tag = 0) {
  const q0 = coordsOf(cube);
  let best = best0, bestSol = null, leafTotal = 0, leafFull = 0;
  const path = [], leaves = [];
  function dfs(depth, tw, fl, sl, cp, so, eu, prevFace, bound) {
    if (++ctr.n > ctr.cap) { ctr.abort = 1; return; }
    if (tw === 0 && fl === 0 && sl === 494) {
      if (depth === bound) {
        const e2 = eu, s2 = so - 11856;
        leaves.push({ d: depth, p: path.slice(0, depth), cp, e2, s2, est: depth + lb2(cp, e2, s2) }); }
      return; }
    const k1 = (tw * 2048 + fl) * 495 + sl, k2 = cp * 11880 + so, k3 = (eu * 8 + prevFace + 1) * 256 + tag;
    const rem = bound - depth;
    const slot = s1Slot(k1, k2, k3);
    if (s1Hit(slot, k1, k2, k3, rem)) return;
    const S = scr[depth]; S.n = 0;
    const comb = (so / 24) | 0;
    for (let m = 0; m < 18; m++) { const f = (m / 3) | 0;
      if (f === prevFace || (prevFace >= 0 && f % 3 === prevFace % 3 && f < prevFace)) continue;
      const ntw = TW[tw * 18 + m], nfl = FL[fl * 18 + m], nsl = SL[sl * 18 + m];
      const h1c = h1(ntw, nfl, nsl);
      if (depth + 1 + h1c > bound) continue;
      const pv = Math.max(h1c, p1d(ntw, nfl, nsl));
      if (depth + 1 + pv > bound) continue;
      const ncp = CP18[cp * 18 + m], nso = SO[so * 18 + m];
      if (depth + 1 + pv >= best) continue;
      const sc = lbNodeT(pv, ntw, nfl, nsl, ncp, nso, 0, best - depth - 1);
      if (depth + 1 + sc >= best) continue;
      const i = S.n++;
      S.m[i]=m; S.tw[i]=ntw; S.fl[i]=nfl; S.sl[i]=nsl; S.cp[i]=ncp; S.so[i]=nso; S.eu[i]=euTrans(eu, comb, m); S.sc[i]=sc; }
    S.cnt.fill(0);
    for (let i = 0; i < S.n; i++) S.cnt[S.sc[i] + 1]++;
    for (let b = 0; b < 31; b++) S.cnt[b + 1] += S.cnt[b];
    for (let i = 0; i < S.n; i++) S.ord[S.cnt[S.sc[i]]++] = i;
    for (let oi = 0; oi < S.n; oi++) { const i = S.ord[oi]; const m = S.m[i];
      path[depth] = m;
      dfs(depth + 1, S.tw[i], S.fl[i], S.sl[i], S.cp[i], S.so[i], S.eu[i], (m / 3) | 0, bound);
      if (ctr.abort) return;
      if (leafTotal + leaves.length >= leafCap) { leafFull = 1; return; } }
    if (!ctr.abort && !leafFull) s1Store(slot, k1, k2, k3, rem);
  }
  const h10 = h1(q0.tw, q0.fl, q0.sl);
  let bDone = Math.max(h10, bStart) - 1;
  for (let b = Math.max(h10, bStart); b < best && b <= h10 + 12 && !ctr.abort && best > lb; b++) {
    leaves.length = 0;
    dfs(0, q0.tw, q0.fl, q0.sl, q0.cp, q0.so, q0.eu, -1, b);
    leafTotal += leaves.length;
    leaves.sort((x, y) => x.est - y.est);
    const deferred = [];
    for (const L of leaves) {
      if (L.est >= best) continue;
      const c2 = { n: 0, cap: 25000, abort: 0 };
      const s2 = solve2c(L.cp, L.e2, L.s2, best - 1 - L.d, c2, cache);
      ctr.n += c2.n;
      if (s2) { best = L.d + s2.length; bestSol = L.p.concat(s2); }
      else if (c2.abort && L.est < best) deferred.push(L);
      if (ctr.n > ctr.cap) { ctr.abort = 1; break; }
      if (best <= lb) break; }
    if (!ctr.abort && best > lb) for (const L of deferred) {
      if (L.est >= best) continue;
      const c2 = { n: 0, cap: 400000, abort: 0 };
      const s2 = solve2c(L.cp, L.e2, L.s2, best - 1 - L.d, c2, cache);
      ctr.n += c2.n;
      if (s2) { best = L.d + s2.length; bestSol = L.p.concat(s2); }
      if (ctr.n > ctr.cap) { ctr.abort = 1; break; }
      if (best <= lb) break; }
    if (!ctr.abort && !leafFull) bDone = b;
  }
  return { sol: bestSol, best, bDone };
}

// Orientations: the same search on the cube rotated so the RL or FB axis plays the UD role,
// and on the inverse cube. A rotation permutes facelets and relabels colours so centres stay
// fixed; solution faces map back through FM. Verified against the kit's cube model.
const ORI = [
  { perm: null, rel: null, fm: [0,1,2,3,4,5] },
  { perm: [42,39,36,43,40,37,44,41,38,6,3,0,7,4,1,8,5,2,24,21,18,25,22,19,26,23,20,15,12,9,16,13,10,17,14,11,33,30,27,34,31,28,35,32,29,47,50,53,46,49,52,45,48,51], rel: [1,3,2,4,0,5], fm: [4,0,2,1,3,5] },
  { perm: [53,52,51,50,49,48,47,46,45,11,14,17,10,13,16,9,12,15,0,1,2,3,4,5,6,7,8,18,19,20,21,22,23,24,25,26,42,39,36,43,40,37,44,41,38,35,34,33,32,31,30,29,28,27], rel: [2,1,3,5,4,0], fm: [5,1,0,2,4,3] },
];
function rotFacelets(fl, o) {
  if (!o.perm) return fl;
  const out = new Array(54);
  for (let d = 0; d < 54; d++) out[d] = FN[o.rel[FN.indexOf(fl[o.perm[d]])]];
  return out.join('');
}
const invMoves = ms => ms.slice().reverse().map(m => FACE(m) * 3 + (2 - m % 3));
function unmap(ms, o, inv) {
  let s = inv ? invMoves(ms) : ms;
  return s.map(m => o.fm[FACE(m)] * 3 + (m % 3));
}
const coordsOf = c => ({ tw: twistOf(c[1]), fl: flipOf(c[3]), sl: sliceOf(c[2]), cp: permOf(c[0]), so: sliceOrderOf(c[2]), eu: epUDOf(c[2]) });
const lbOf = q => lbNode(q.tw, q.fl, q.sl, q.cp, q.so, q.eu);

// Optimal search: IDA* over the total length B, from the lower bound upward. The DFS
// walks phase-1 paths pruned by depth + lower bound <= B; G1 nodes get an optimal
// phase 2 within the remaining budget, and from a G1 node only non-G1 moves continue
// the phase-1 path (every optimal solution splits that way at its last non-G1 move).
// A transposition table records, per full state, the largest remaining budget already
// exhausted without a solution. The first B that yields a solution is optimal.
// Canonical-state machinery for symmetry-reduced phase-1 search: for each UD-axis
// symmetry, the edge position permutation and cubie relabeling (ep'[j] = relabel[ep[pos[j]]]),
// the inverse symmetry, and move conjugation (real move = sym^-1 . m . sym).
// Syms achieving the minimal twist image (canonicalization candidates).
const twMinMask = new Int32Array(2187);
for (let tw = 0; tw < 2187; tw++) { let mn = 9999, mask = 0;
  for (let s = 0; s < 16; s++) { const v = twSym[s * 2187 + tw]; if (v < mn) { mn = v; mask = 1 << s; } else if (v === mn) mask |= 1 << s; }
  twMinMask[tw] = mask; }
// Canonical symmetry of a phase-1 state: minimise (twist, slice, cornerPerm, sliceOrder)
// lexicographically over the 16 UD-axis symmetries. (Flip is excluded: it is not closed
// under the x/z-swap symmetries; the canonical flip is computed via flipImage instead.)
function canonSym(tw, sl, cp, so) {
  let mask = twMinMask[tw], bs = 0, bl = 1e9, bc = 1e9, bo = 1e9;
  for (let s = 0; s < 16; s++) { if (!(mask & (1 << s))) continue;
    const l = slSym[s * 495 + sl];
    if (l < bl) { bl = l; bc = cpSym[s * 40320 + cp]; bo = soSym[s * 11880 + so]; bs = s; }
    else if (l === bl) { const c = cpSym[s * 40320 + cp];
      if (c < bc) { bc = c; bo = soSym[s * 11880 + so]; bs = s; }
      else if (c === bc) { const o = soSym[s * 11880 + so]; if (o < bo) { bo = o; bs = s; } } } }
  return bs;
}

// Exact phase-1 distances over canonical (twist, flip, slice) states, capped
// at 8: the flip image under a symmetry depends only on the slice
// combination, so canonical (twist, flip, slice) transitions are closed.
// Canonical twist values (orbit minima) index the dense table.
const twRank = new Int16Array(2187).fill(-1), twCanonVal = [];
for (let tw = 0; tw < 2187; tw++) {
  let mn = 9999; for (let s = 0; s < 16; s++) mn = Math.min(mn, twSym[s * 2187 + tw]);
  if (mn === tw) { twRank[tw] = twCanonVal.length; twCanonVal.push(tw); }
}
function canonP1(tw, fl, sl) {
  let mask = twMinMask[tw], bs = 0, bl = 1e9, bf = 1e9;
  for (let s = 0; s < 16; s++) { if (!(mask & (1 << s))) continue;
    const l = slSym[s * 495 + sl];
    if (l < bl) { bl = l; bf = flipBitPerm[s * 2048 + fl] ^ dmComb[s * 495 + sl]; bs = s; }
    else if (l === bl) { const f = flipBitPerm[s * 2048 + fl] ^ dmComb[s * 495 + sl]; if (f < bf) { bf = f; bs = s; } } }
  return ((twRank[twSym[bs * 2187 + tw]] * 495) + bl) * 2048 + bf;
}
const P1CAP = 8;
const p1Dist = (() => {
  const NS = twCanonVal.length * 495 * 2048;
  const dist = new Uint8Array((NS + 1) >> 1);
  const getD = (i) => (dist[i >> 1] >> ((i & 1) * 4)) & 15;
  const setD = (i, v) => { dist[i >> 1] |= v << ((i & 1) * 4); };
  const seed = canonP1(0, 0, 494);
  setD(seed, 1);
  let front = new Uint32Array([seed]), fn = 1;
  for (let d = 0; d < P1CAP; d++) {
    let next = new Uint32Array(1 << 20), nn = 0;
    for (let fi = 0; fi < fn; fi++) {
      const cur = front[fi];
      const fl = cur % 2048, t = (cur - fl) / 2048, sl = t % 495, twi = (t - sl) / 495;
      const tw = twCanonVal[twi];
      const tw18 = tw * 18, fl18 = fl * 18, sl18 = sl * 18;
      for (let m = 0; m < 18; m++) {
        const ni = canonP1(TW[tw18 + m], FL[fl18 + m], SL[sl18 + m]);
        if (getD(ni) === 0) { setD(ni, d + 2);
          if (nn >= next.length) { const nx = new Uint32Array(next.length * 2); nx.set(next); next = nx; }
          next[nn++] = ni; } } }
    front = next.subarray(0, nn); fn = nn; }
  return dist;
})();
function p1d(tw, fl, sl) {
  const i = canonP1(tw, fl, sl);
  const v = (p1Dist[i >> 1] >> ((i & 1) * 4)) & 15;
  return v === 0 ? P1CAP + 1 : v - 1;
}

// ---- Improvement hunt: A* over canonical phase-1 states with a backward ball ----
// The ball holds every canonical state within 6 moves of solved (exact distance,
// parent move and frame for path reconstruction). A* expands canonical states by
// f = depth + lbNode (Dial buckets, sort-merge dedup against visited keys); a
// generated state that is in G1 gets an exact phase 2, and a state found in the
// ball closes the solution through the ball segment. Both goals only fire when
// they beat the incumbent, and children with f >= best are pruned, so exhausting
// the buckets proves the incumbent optimal.
const IDSYM = (() => { for (let s = 0; s < 16; s++) if (symComp[s * 16 + s] === s) return s; return 0; })();
const INV_P = [2, 1, 0];
const invMove = (m) => ((m / 3) | 0) * 3 + INV_P[m % 3];
function mergeMoves(sol) {
  const out = [];
  for (const m of sol) {
    const f = (m / 3) | 0, e = [1, 2, 3][m % 3];
    if (out.length && ((out[out.length - 1] / 3) | 0) === f) {
      const e2 = ([1, 2, 3][out[out.length - 1] % 3] + e) % 4;
      out.pop();
      if (e2) out.push(f * 3 + [0, 0, 1, 2][e2]);
    } else out.push(m);
  }
  return out;
}
// Canonical children of a canonical state: fills `out` (parallel arrays) with
// (ctw,cfl,csl,ccp,cso,ceu,cs,m,lb) for every move passing the face rule and the
// caller's f-prune (depth + 1 + lb < best). Returns the child count.
const epTmpA = new Uint8Array(12);
const TTN = 1 << 21, TTM = TTN - 1;
// Persistent TT for search1, never cleared. Entries are tagged per
// (cube, orientation) chain and hit only on exact remaining depth, so a
// stored subtree was enumerated at the same bound and depth under a
// best-prune at least as weak as any later query in the same chain.
const ttS1 = new Uint32Array(TTN), ttS2 = new Uint32Array(TTN), ttS3 = new Uint32Array(TTN);
function s1Slot(k1, k2, k3) {
  return (Math.imul(k1, 2654435761) ^ Math.imul(k2, 40503) ^ Math.imul(k3, 668265263)) & TTM;
}
function s1Hit(slot, k1, k2, k3, rem) {
  return ttS3[slot] !== 0 && ttS1[slot] === k1 && ttS2[slot] === k2 && (ttS3[slot] >> 5) === k3 && (ttS3[slot] & 31) === rem;
}
function s1Store(slot, k1, k2, k3, rem) {
  if (ttS1[slot] !== k1 || ttS2[slot] !== k2 || (ttS3[slot] >> 5) !== k3 || rem > (ttS3[slot] & 31)) {
    ttS1[slot] = k1; ttS2[slot] = k2; ttS3[slot] = k3 * 32 + rem; }
}
// Guaranteed fallback: plain two-phase IDA* (phase 1 by h1, then optimal phase 2
// with a large cap). Only used if the seeded search somehow finds nothing, so every
// instance always receives a valid solution.
function fallbackSolve(cube) {
  const q = coordsOf(cube);
  const path = [];
  let leaf = null;
  function dfs1(depth, tw, fl, sl, cp, so, eu, pf, B) {
    if (tw === 0 && fl === 0 && sl === 494) { leaf = { cp, eu, sp: so - 11856, p: path.slice(0, depth) }; return true; }
    if (depth + h1(tw, fl, sl) > B) return false;
    const comb = (so / 24) | 0;
    for (let m = 0; m < 18; m++) { const f = (m / 3) | 0;
      if (f === pf || (pf >= 0 && f % 3 === pf % 3 && f < pf)) continue;
      path[depth] = m;
      if (dfs1(depth + 1, TW[tw * 18 + m], FL[fl * 18 + m], SL[sl * 18 + m], CP18[cp * 18 + m], SO[so * 18 + m], euTrans(eu, comb, m), f, B)) return true; }
    return false;
  }
  for (let B = h1(q.tw, q.fl, q.sl); B <= 14 && !leaf; B++) dfs1(0, q.tw, q.fl, q.sl, q.cp, q.so, q.eu, -1, B);
  const c2 = { n: 0, cap: 60000000, abort: 0 };
  const s2 = solve2c(leaf.cp, leaf.eu, leaf.sp, 20, c2, new Map());
  return leaf.p.concat(s2 || []);
}
let SEEDSCALE = 1;
function seedCube(fl, cubeIdx) {
  const oris = [];
  for (const o of ORI) {
    const cA = fromFacelets(rotFacelets(fl, o));
    for (const inv of [0, 1]) {
      const c = inv ? invCube(cA) : cA;
      const q = coordsOf(c);
      oris.push({ o, inv, c, lb: lbOf(q), h1: h1(q.tw, q.fl, q.sl), tag: (cubeIdx * 4 + oris.length) % 256, bDone: 0 }); }
  }
  const LB = Math.max(...oris.map(x => x.lb));
  let best = 99, bestSol = null;
  const cache = new Map();
  const byLb = oris.slice().sort((a, b) => a.lb - b.lb || a.h1 - b.h1);
  let oi = 0;
  for (const x of byLb) {
    const ctr = { n: 0, cap: Math.round((oi < 2 ? 190000 : 85000) * SEEDSCALE), abort: 0 }; oi++;
    const r = search1(x.c, ctr, 60000, LB, cache, 99, 0, x.tag);
    x.bDone = r.bDone;
    if (r.sol && r.best < best) { best = r.best; bestSol = unmap(r.sol, x.o, x.inv); }
    if (best <= LB) break; }
  if (!bestSol) { bestSol = fallbackSolve(oris[0].c); best = bestSol.length; }
  // Proving orientation: tightest lower bound first.
  const byTight = oris.slice().sort((a, b) => b.lb - a.lb || a.h1 - b.h1);
  return { LB, best, sol: bestSol, oris: byTight, cache, proven: best <= LB ? 1 : 0 };
}
const TT4N = 1 << 21, TT4M = TT4N - 1;
const tt4K1 = new Uint32Array(TT4N), tt4K2 = new Uint32Array(TT4N), tt4K3 = new Uint32Array(TT4N);
const isP2 = new Uint8Array(18);
for (let m = 0; m < 18; m++) { const f = (m / 3) | 0; isP2[m] = (f === 0 || f === 3 || m % 3 === 1) ? 1 : 0; }
const scr4 = Array.from({ length: 64 }, () => ({ n: 0, m: new Int32Array(18), tw: new Int32Array(18), fl: new Int32Array(18), sl: new Int32Array(18), cp: new Int32Array(18), so: new Int32Array(18), eu: new Int32Array(18), lb: new Int32Array(18), ord: new Int32Array(18) }));
function hunt4(cube, LB, best, ctr, cache) {
  const q = coordsOf(cube);
  const s0 = canonSym(q.tw, q.sl, q.cp, q.so);
  const rtw = twSym[s0 * 2187 + q.tw], rfl = flipImageF(s0, q.fl, q.so, q.eu), rsl = slSym[s0 * 495 + q.sl];
  const rcp = cpSym[s0 * 40320 + q.cp], rso = soSym[s0 * 11880 + q.so];
  const reu = euImage(s0, q.eu, (q.so / 24) | 0);
  let curBest = best, curSol = null, soft = 0;
  if (rtw === 0 && rfl === 0 && rsl === 494) {
    const c2 = { n: 0, cap: 4000000, abort: 0 };
    const s = solve2c(rcp, reu, rso - 11856, curBest - 1, c2, cache);
    ctr.n += c2.n;
    if (s) { curBest = s.length; curSol = s.map(p => conjMove[s0][p]); }
    return { best: curBest, sol: curSol, proven: c2.abort ? 0 : 1 };
  }
  const pathM = new Int32Array(32), pathFrame = new Int32Array(32);
  pathFrame[0] = s0;
  function assemble(depth, s) {
    const out = [];
    for (let d = 1; d <= depth; d++) out.push(conjMove[pathFrame[d - 1]][pathM[d]]);
    for (const p of s) out.push(conjMove[pathFrame[depth]][p]);
    return mergeMoves(out);
  }
  function dfs(tw, fl, sl, cp, so, eu, pf, depth) {
    if (++ctr.n > ctr.cap) { ctr.abort = 1; return; }
    const k1 = (tw * 2048 + fl) * 495 + sl, k2 = cp * 11880 + so, k3 = eu * 128 + pathFrame[depth] * 8 + pf + 1;
    const inG1 = tw === 0 && fl === 0 && sl === 494;
    let g1soft = 0;
    if (inG1 && depth + lb2(cp, eu, so - 11856) < curBest) {
      const c2 = { n: 0, cap: 400000, abort: 0 };
      const s = solve2c(cp, eu, so - 11856, curBest - 1 - depth, c2, cache);
      ctr.n += c2.n;
      if (c2.abort) { soft = 1; g1soft = 1; }
      else if (s) { const sol = assemble(depth, s); if (sol.length < curBest) { curBest = sol.length; curSol = sol; } } }
    const rem = curBest - depth;
    const slot = (Math.imul(k1, 2654435761) ^ Math.imul(k2, 40503) ^ Math.imul(k3, 668265263)) & TT4M;
    if (tt4K3[slot] !== 0 && tt4K1[slot] === k1 && tt4K2[slot] === k2 && (tt4K3[slot] >> 5) === k3 && (tt4K3[slot] & 31) >= rem) return;
    const soft0 = soft;
    const S = scr4[depth]; S.n = 0;
    const comb = (so / 24) | 0;
    for (let m = 0; m < 18; m++) {
      const f = (conjMove[pathFrame[depth]][m] / 3) | 0;
      if (f === pf || (pf >= 0 && f % 3 === pf % 3 && f < pf)) continue;
      if (inG1 && isP2[m] && !g1soft) continue;
      const ntw = TW[tw * 18 + m], nfl = FL[fl * 18 + m], nsl = SL[sl * 18 + m];
      const h1c = h1(ntw, nfl, nsl);
      if (depth + 1 + h1c >= curBest) continue;
      const pv = Math.max(h1c, p1d(ntw, nfl, nsl));
      if (depth + 1 + pv >= curBest) continue;
      const ncp = CP18[cp * 18 + m], nso = SO[so * 18 + m];
      const lb = lbNodeT(pv, ntw, nfl, nsl, ncp, nso, 0, curBest - depth - 1);
      if (depth + 1 + lb >= curBest) continue;
      const i = S.n++;
      S.m[i]=m; S.tw[i]=ntw; S.fl[i]=nfl; S.sl[i]=nsl; S.cp[i]=ncp; S.so[i]=nso; S.eu[i]=euTrans(eu, comb, m); S.lb[i]=lb * 32 + h1c; }
    for (let i = 0; i < S.n; i++) S.ord[i] = i;
    for (let i = 1; i < S.n; i++) { const oi = S.ord[i], kv = S.lb[oi]; let j = i - 1;
      while (j >= 0 && S.lb[S.ord[j]] > kv) { S.ord[j + 1] = S.ord[j]; j--; } S.ord[j + 1] = oi; }
    for (let oix = 0; oix < S.n; oix++) {
      const i = S.ord[oix];
      const m = S.m[i], ntw = S.tw[i], nfl = S.fl[i], nsl = S.sl[i], ncp = S.cp[i], nso = S.so[i], neu = S.eu[i];
      const cs = canonSym(ntw, nsl, ncp, nso);
      const ctw = twSym[cs * 2187 + ntw], csl = slSym[cs * 495 + nsl];
      const cfl = flipImageF(cs, nfl, nso, neu);
      const ccp = cpSym[cs * 40320 + ncp], cso = soSym[cs * 11880 + nso];
      const ceu = euImage(cs, neu, (nso / 24) | 0);
      pathM[depth + 1] = m; pathFrame[depth + 1] = symComp[cs * 16 + pathFrame[depth]];
      dfs(ctw, cfl, csl, ccp, cso, ceu, (conjMove[pathFrame[depth]][m] / 3) | 0, depth + 1);
      if (ctr.abort) return; }
    if (!ctr.abort && soft === soft0) {
      const B = curBest - depth;
      if (B > 0 && (tt4K1[slot] !== k1 || tt4K2[slot] !== k2 || (tt4K3[slot] >> 5) !== k3 || B > (tt4K3[slot] & 31))) {
        tt4K1[slot] = k1; tt4K2[slot] = k2; tt4K3[slot] = k3 * 32 + B; } }
  }
  dfs(rtw, rfl, rsl, rcp, rso, reu, -1, 0);
  return { best: curBest, sol: curSol, proven: (!ctr.abort && !soft) ? 1 : 0 };
}

function proveCube(seed, budgetB) {
  let { best, sol } = seed;
  let rem = budgetB;
  const s1run = (x, cap) => {
    const ctr = { n: 0, cap: Math.min(rem, cap), abort: 0 };
    const sr = search1(x.c, ctr, 150000, seed.LB, seed.cache, best, (x.bDone || 0) + 1, x.tag);
    x.bDone = Math.max(x.bDone || 0, sr.bDone);
    rem -= ctr.n;
    if (sr.sol && sr.best < best) { best = sr.best; sol = unmap(sr.sol, x.o, x.inv); }
  };
  const NO = seed.oris.length;
  // Breadth first: complete the b=13 leaf enumeration on every orientation
  // (cheap (13,6)-class wins hide in unpredictable orientations), then
  // rotate slices that push each orientation toward b=14 completion
  // (transposition entries persist, so slices resume losslessly).
  const capA = Math.min(380000, Math.ceil(budgetB * 0.78 / NO));
  for (let oi = 0; oi < NO && rem > 0 && best > seed.LB; oi++) s1run(seed.oris[oi], capA);
  const capB = Math.ceil(budgetB * 0.17 / NO);
  for (let oi = 0; oi < NO && rem > 0 && best > seed.LB; oi++) s1run(seed.oris[oi], capB);
  if (rem > 0 && best > seed.LB) {
    const x = seed.oris[0];
    const ctr = { n: 0, cap: Math.min(rem, Math.ceil(budgetB * 0.05)), abort: 0 };
    const r = hunt4(x.c, seed.LB, best, ctr, seed.cache);
    rem -= ctr.n;
    if (r.sol && r.best < best) { best = r.best; sol = unmap(r.sol, x.o, x.inv); }
    if (r.proven) return { sol, best, proven: 1, used: budgetB - rem };
  }
  return { sol, best, proven: best <= seed.LB ? 1 : 0, used: budgetB - rem };
}

const IN = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const NAMES = ['U',"U2","U'",'R','R2',"R'",'F','F2',"F'",'D','D2',"D'",'L','L2',"L'",'B','B2',"B'"];
const jobs = readdirSync(IN).sort().map(id => ({ id, fl: readFileSync(join(IN, id, 'cube.txt'), 'utf8').trim() }));
const writeSol = (id, sol) => {
  mkdirSync(join(OUT, id), { recursive: true });
  writeFileSync(join(OUT, id, 'solution.txt'), (sol || []).map(m => NAMES[m]).join(' ') + '\n');
};
// Stage 1: seed every cube and write its solution immediately, so a valid output
// exists for every instance before any proving work starts.
if (jobs.length > 10) SEEDSCALE = 10 / jobs.length;
const seeds = jobs.map((j, i) => { const sd = seedCube(j.fl, i); writeSol(j.id, sd.sol); return sd; });
// Stage 2: proving search in budget chunks, cubes ordered by their gap to
// the lower bound (the bound understates the optimum by roughly seven moves
// on these scrambles, so a gap near seven likely means the incumbent is
// already optimal and deserves only a probe share).
let budget = jobs.length <= 10 ? 5200000 : Math.max(1000000, Math.round(5200000 * 10 / jobs.length));
for (let round = 0; round < 4 && budget > 0; round++) {
  const order = jobs.map((j, i) => i).filter(i => !seeds[i].proven)
    .sort((a, b) => (seeds[b].best - seeds[a].best) || ((seeds[b].best - seeds[b].LB) - (seeds[a].best - seeds[a].LB)));
  let improved = 0;
  for (const i of order) {
    if (budget <= 0) break;
    const sd = seeds[i];
    const chunk = Math.min(budget, sd.best >= 20 ? 2600000 : sd.best >= 19 ? 450000 : sd.best >= 18 ? 250000 : 100000);
    const r = proveCube(sd, chunk);
    budget -= r.used;
    if (r.sol && r.best < sd.best) { sd.best = r.best; sd.sol = r.sol; writeSol(jobs[i].id, r.sol); improved = 1; }
    sd.proven = r.proven;
  }
  if (!improved && round >= 2) break;
}
