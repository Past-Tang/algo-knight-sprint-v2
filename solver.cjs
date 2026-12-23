'use strict';
const fs = process.getBuiltinModule('node:fs');
const DR = [-2, -2, -1, -1, 1, 1, 2, 2];
const DC = [-1, 1, -2, 2, -2, 2, -1, 1];

function kH(a, b) {
  if (a < b) { const t = a; a = b; b = t; }
  if (a === 1 && b === 0) return 3;
  if (a === 2 && b === 2) return 4;
  let h = (a + 1) >> 1;
  const s = ((a + b + 2) * 10923) >> 15;
  if (s > h) h = s;
  return h + ((h ^ a ^ b) & 1);
}

function hasOpen(buf, gs, n, st, r, c) {
  for (let k = 0; k < 8; k++) {
    const nr = r + DR[k], nc = c + DC[k];
    if (nr >= 0 && nr < n && nc >= 0 && nc < n && (buf[gs + nr * st + nc] & 4)) return true;
  }
  return false;
}

function zSlack(buf, gs, n, st, sr, sc, er, ec, dx0, dy0) {
  if ((dx0 === 1 && dy0 === 0) || (dx0 === 2 && dy0 === 2)) return -2;
  const h0 = kH(dx0, dy0);
  const M = 4096;
  const stk = new Int32Array(M), vis = new Int32Array(M);
  const sOff = gs + sr * st + sc, ePk = (er << 11) | ec;
  buf[sOff] |= 128; vis[0] = sOff; stk[0] = (sr << 11) | sc;
  let top = 1, vL = 1, minH = h0 + 1, stl = 0;
  while (top > 0) {
    const u = stk[--top], cr = u >>> 11, cc = u & 2047;
    const ux = cr > er ? cr - er : er - cr, uy = cc > ec ? cc - ec : ec - cc;
    const hu = kH(ux, uy);
    if (hu < minH) minH = hu;
    else if (++stl > 128) break;
    const sR = cr <= er ? 1 : -1, sC = cc <= ec ? 1 : -1;
    let rA, cA, rB, cB;
    if (ux >= uy) { rA = sR; cA = sC + sC; rB = sR + sR; cB = sC; }
    else { rA = sR + sR; cA = sC; rB = sR; cB = sC + sC; }
    for (let k = 0; k < 8; k++) {
      let nr, nc;
      if (k === 6) { nr = cr + rA; nc = cc + cA; }
      else if (k === 7) { nr = cr + rB; nc = cc + cB; }
      else {
        nr = cr + DR[k]; nc = cc + DC[k];
        if ((nr === cr + rA && nc === cc + cA) || (nr === cr + rB && nc === cc + cB)) continue;
      }
      if (nr < 0 || nr >= n || nc < 0 || nc >= n) continue;
      const o = gs + nr * st + nc, b = buf[o];
      if (b >= 128 || !(b & 4)) continue;
      const pk = (nr << 11) | nc;
      if (pk === ePk) { for (let i = 0; i < vL; i++) buf[vis[i]] &= 127; return h0; }
      if (kH(nr > er ? nr - er : er - nr, nc > ec ? nc - ec : ec - nc) >= hu) continue;
      if (vL >= M) { stl = 999; break; }
      buf[o] = b | 128; vis[vL++] = o; stk[top++] = pk;
    }
    if (stl > 128) break;
  }
  for (let i = 0; i < vL; i++) buf[vis[i]] &= 127;
  return -2;
}

function probe(buf, gs, n, st, rr, rc, tr, tc) {
  const L = 8192;
  const q = new Int32Array(L + 8), vis = new Int32Array(L + 8);
  const sO = gs + rr * st + rc, tO = gs + tr * st + tc;
  buf[sO] |= 128; vis[0] = sO; q[0] = (rr << 11) | rc;
  let h = 0, t = 1, vL = 1;
  while (h < t) {
    const u = q[h++], r = u >>> 11, c = u & 2047;
    for (let k = 0; k < 8; k++) {
      const nr = r + DR[k], nc = c + DC[k];
      if (nr < 0 || nr >= n || nc < 0 || nc >= n) continue;
      const o = gs + nr * st + nc;
      if (o === tO) { for (let i = 0; i < vL; i++) buf[vis[i]] &= 127; return 0; }
      const b = buf[o];
      if (b >= 128 || !(b & 4)) continue;
      if (t >= L) { for (let i = 0; i < vL; i++) buf[vis[i]] &= 127; return 0; }
      buf[o] = b | 128; vis[vL++] = o; q[t++] = (nr << 11) | nc;
    }
  }
  for (let i = 0; i < vL; i++) buf[vis[i]] &= 127;
  return -1;
}

function solve(buf) {
  let pos = 0, n = 0;
  while (pos < buf.length) {
    const ch = buf[pos++];
    if (ch === 10) break;
    if (ch >= 48 && ch <= 57) n = n * 10 + (ch - 48);
  }
  if (n < 2) return -1;
  const gs = pos, st = buf[gs + n] === 13 ? n + 2 : n + 1;
  const sA = buf.indexOf(83, gs), eA = buf.indexOf(69, gs);
  if (sA < 0 || eA < 0) return -1;
  if (sA === eA) return 0;
  const sO = sA - gs, eO = eA - gs;
  const sr = (sO / st) | 0, sc = sO - sr * st, er = (eO / st) | 0, ec = eO - er * st;
  const dx = sr > er ? sr - er : er - sr, dy = sc > ec ? sc - ec : ec - sc;
  if ((dx === 1 && dy === 2) || (dx === 2 && dy === 1)) return 1;
  if (!hasOpen(buf, gs, n, st, sr, sc) || !hasOpen(buf, gs, n, st, er, ec)) return -1;
  const z = zSlack(buf, gs, n, st, sr, sc, er, ec, dx, dy);
  if (z !== -2) return z;
  if (n >= 64 && probe(buf, gs, n, st, er, ec, sr, sc) === -1) return -1;
  return require('./b.cjs')(buf, gs, n, st, sr, sc, er, ec);
}

const inD = process.env.MAKEFUN_INPUT_DIR || '/input';
const outD = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const inP = inD.endsWith('/') || inD.endsWith('\\') ? inD : inD + '/';
const outP = outD.endsWith('/') || outD.endsWith('\\') ? outD : outD + '/';
for (const nm of fs.readdirSync(inD)) {
  if (nm.endsWith('.in')) {
    fs.writeFileSync(outP + nm.slice(0, -3) + '.out', solve(fs.readFileSync(inP + nm)) + '\n');
    break;
  }
}
process.exit(0);
