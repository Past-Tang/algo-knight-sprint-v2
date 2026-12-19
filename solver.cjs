const fs = process.getBuiltinModule
  ? process.getBuiltinModule('node:fs')
  : require('node:fs');

const DR = [-2, -2, -1, -1, 1, 1, 2, 2];
const DC = [-1, 1, -2, 2, -2, 2, -1, 1];

function hasOpenMove(buf, gs, n, stride, r, c) {
  for (let k = 0; k < 8; k++) {
    const nr = r + DR[k], nc = c + DC[k];
    if (nr >= 0 && nr < n && nc >= 0 && nc < n && (buf[gs + nr * stride + nc] & 4) !== 0) {
      return true;
    }
  }
  return false;
}

// Admissible parity-tight zero-slack DFS (f === hp0) for open and edge-to-edge grids (<0.1 ms).
// Cleanly restores bit-7 visited marks on abort so tagBorderCells + solveBidirectionalBFS see pristine bytes.
function zeroSlackSearch(buf, gs, n, stride, sr, sc, er, ec, dx0, dy0) {
  let hp0 = (dx0 + 1) >> 1;
  const hy0 = (dy0 + 1) >> 1;
  if (hy0 > hp0) hp0 = hy0;
  const hs0 = ((dx0 + dy0 + 2) * 10923) >> 15;
  if (hs0 > hp0) hp0 = hs0;
  hp0 += (hp0 ^ dx0 ^ dy0) & 1;

  const stk = new Int32Array(3072);
  const vis = new Int32Array(4608);
  const sOff = gs + sr * stride + sc;
  const ePack = (er << 11) | ec;
  buf[sOff] |= 128;
  vis[0] = sOff;
  stk[0] = (sr << 11) | sc;
  let top = 1, vLen = 1, minH = hp0 + 1, stalls = 0;

  while (top > 0) {
    const u = stk[--top];
    const r = u >>> 11, c = u & 2047;
    const udx = r > er ? r - er : er - r;
    const udy = c > ec ? c - ec : ec - c;
    let hu = (udx + 1) >> 1;
    const huy = (udy + 1) >> 1;
    if (huy > hu) hu = huy;
    const hus = ((udx + udy + 2) * 10923) >> 15;
    if (hus > hu) hu = hus;
    hu += (hu ^ udx ^ udy) & 1;

    if (hu < minH) minH = hu;
    else if (++stalls > 64) break;

    const sRow = r <= er ? 1 : -1;
    const sCol = c <= ec ? 1 : -1;
    let rA, cA, rB, cB;
    if (udx >= udy) {
      rA = sRow; cA = sCol + sCol;
      rB = sRow + sRow; cB = sCol;
    } else {
      rA = sRow + sRow; cA = sCol;
      rB = sRow; cB = sCol + sCol;
    }

    for (let k = 0; k < 8; k++) {
      let nr, nc;
      if (k === 6) {
        nr = r + rA; nc = c + cA;
      } else if (k === 7) {
        nr = r + rB; nc = c + cB;
      } else {
        nr = r + DR[k]; nc = c + DC[k];
        if ((nr === r + rA && nc === c + cA) || (nr === r + rB && nc === c + cB)) continue;
      }
      if (nr < 0 || nr >= n || nc < 0 || nc >= n) continue;
      const o = gs + nr * stride + nc;
      const b = buf[o];
      if (b >= 128 || (b & 4) === 0) continue;
      const pack = (nr << 11) | nc;
      if (pack === ePack) return hp0;

      const ndx = nr > er ? nr - er : er - nr;
      const ndy = nc > ec ? nc - ec : ec - nc;
      let hv = (ndx + 1) >> 1;
      const hy = (ndy + 1) >> 1;
      if (hy > hv) hv = hy;
      const hs = ((ndx + ndy + 2) * 10923) >> 15;
      if (hs > hv) hv = hs;
      hv += (hv ^ ndx ^ ndy) & 1;
      if (hv >= hu) continue;

      if (vLen >= 4608 || top >= 3072) { stalls = 65; break; }
      buf[o] = b | 128;
      vis[vLen++] = o;
      stk[top++] = pack;
    }
    if (stalls > 64) break;
  }

  for (let i = 0; i < vLen; i++) buf[vis[i]] &= 127;
  return -2;
}

function tagBorderCells(buf, gs, n, stride) {
  const n1 = n - 1, n2 = n - 2;
  for (let r = 0; r < n; r++) {
    if (r === 2 && n > 4) r = n2;
    const base = gs + r * stride;
    for (let c = 0; c < n; c++) buf[base + c] |= 128;
  }
  for (let r = 2; r < n2; r++) {
    const base = gs + r * stride;
    buf[base] |= 128;
    buf[base + 1] |= 128;
    buf[base + n2] |= 128;
    buf[base + n1] |= 128;
  }
}

// Zero-copy in-place bidirectional smaller-frontier BFS directly on raw input Buffer.
// Open '.' = 46 (or 174 on 2-cell border); S-visited = 16; E-visited = 64; '#' = 35/163; '\n' = 10.
function solveBidirectionalBFS(buf, gs, n, stride, sr, sc, er, ec) {
  const sAbs = gs + sr * stride + sc;
  const eAbs = gs + er * stride + ec;

  tagBorderCells(buf, gs, n, stride);
  buf[sAbs] = 16;
  buf[eAbs] = 64;

  const n2 = n - 2;
  const maxCells = n * n;
  const initCap = maxCells < 32768 ? maxCells : 32768;
  let sCur = new Int32Array(initCap);
  let eCur = new Int32Array(initCap);
  let nxt = new Int32Array(initCap);

  const sBorder = sr < 2 || sr >= n2 || sc < 2 || sc >= n2;
  const eBorder = er < 2 || er >= n2 || ec < 2 || ec >= n2;
  sCur[0] = sBorder ? (sAbs | -2147483648) : sAbs;
  eCur[0] = eBorder ? (eAbs | -2147483648) : eAbs;
  let sLen = 1, eLen = 1, sDist = 0, eDist = 0;

  const s2 = stride + stride;
  const d0 = -s2 - 1, d1 = -s2 + 1, d2 = -stride - 2, d3 = -stride + 2;
  const d4 = stride - 2, d5 = stride + 2, d6 = s2 - 1, d7 = s2 + 1;

  while (sLen > 0 && eLen > 0) {
    const meetDist = sDist + eDist + 1;
    if (sLen <= eLen) {
      if (sLen > (nxt.length >>> 3) && nxt.length < maxCells) {
        const need = sLen << 3;
        let nc = nxt.length;
        while (nc < need && nc < maxCells) nc <<= 1;
        nxt = new Int32Array(nc < maxCells ? nc : maxCells);
      }
      let nLen = 0;
      for (let i = 0; i < sLen; i++) {
        const u = sCur[i];
        if (u >= 0) {
          let o = u + d0, b = buf[o]; if (b & 68) { if (b & 64) return meetDist; buf[o] = 16; nxt[nLen++] = o | ((b & 128) << 24); }
          o = u + d1; b = buf[o]; if (b & 68) { if (b & 64) return meetDist; buf[o] = 16; nxt[nLen++] = o | ((b & 128) << 24); }
          o = u + d2; b = buf[o]; if (b & 68) { if (b & 64) return meetDist; buf[o] = 16; nxt[nLen++] = o | ((b & 128) << 24); }
          o = u + d3; b = buf[o]; if (b & 68) { if (b & 64) return meetDist; buf[o] = 16; nxt[nLen++] = o | ((b & 128) << 24); }
          o = u + d4; b = buf[o]; if (b & 68) { if (b & 64) return meetDist; buf[o] = 16; nxt[nLen++] = o | ((b & 128) << 24); }
          o = u + d5; b = buf[o]; if (b & 68) { if (b & 64) return meetDist; buf[o] = 16; nxt[nLen++] = o | ((b & 128) << 24); }
          o = u + d6; b = buf[o]; if (b & 68) { if (b & 64) return meetDist; buf[o] = 16; nxt[nLen++] = o | ((b & 128) << 24); }
          o = u + d7; b = buf[o]; if (b & 68) { if (b & 64) return meetDist; buf[o] = 16; nxt[nLen++] = o | ((b & 128) << 24); }
        } else {
          const rel = (u & 0x7fffffff) - gs;
          const r = (rel / stride) | 0;
          const c = rel - r * stride;
          for (let k = 0; k < 8; k++) {
            const nr = r + DR[k], nc = c + DC[k];
            if (nr < 0 || nr >= n || nc < 0 || nc >= n) continue;
            const o = gs + nr * stride + nc;
            const b = buf[o];
            if (b & 68) {
              if (b & 64) return meetDist;
              buf[o] = 16;
              nxt[nLen++] = o | ((b & 128) << 24);
            }
          }
        }
      }
      const tmp = sCur;
      sCur = nxt;
      nxt = tmp;
      sLen = nLen;
      sDist++;
    } else {
      if (eLen > (nxt.length >>> 3) && nxt.length < maxCells) {
        const need = eLen << 3;
        let nc = nxt.length;
        while (nc < need && nc < maxCells) nc <<= 1;
        nxt = new Int32Array(nc < maxCells ? nc : maxCells);
      }
      let nLen = 0;
      for (let i = 0; i < eLen; i++) {
        const u = eCur[i];
        if (u >= 0) {
          let o = u + d0, b = buf[o]; if (b & 20) { if (b & 16) return meetDist; buf[o] = 64; nxt[nLen++] = o | ((b & 128) << 24); }
          o = u + d1; b = buf[o]; if (b & 20) { if (b & 16) return meetDist; buf[o] = 64; nxt[nLen++] = o | ((b & 128) << 24); }
          o = u + d2; b = buf[o]; if (b & 20) { if (b & 16) return meetDist; buf[o] = 64; nxt[nLen++] = o | ((b & 128) << 24); }
          o = u + d3; b = buf[o]; if (b & 20) { if (b & 16) return meetDist; buf[o] = 64; nxt[nLen++] = o | ((b & 128) << 24); }
          o = u + d4; b = buf[o]; if (b & 20) { if (b & 16) return meetDist; buf[o] = 64; nxt[nLen++] = o | ((b & 128) << 24); }
          o = u + d5; b = buf[o]; if (b & 20) { if (b & 16) return meetDist; buf[o] = 64; nxt[nLen++] = o | ((b & 128) << 24); }
          o = u + d6; b = buf[o]; if (b & 20) { if (b & 16) return meetDist; buf[o] = 64; nxt[nLen++] = o | ((b & 128) << 24); }
          o = u + d7; b = buf[o]; if (b & 20) { if (b & 16) return meetDist; buf[o] = 64; nxt[nLen++] = o | ((b & 128) << 24); }
        } else {
          const rel = (u & 0x7fffffff) - gs;
          const r = (rel / stride) | 0;
          const c = rel - r * stride;
          for (let k = 0; k < 8; k++) {
            const nr = r + DR[k], nc = c + DC[k];
            if (nr < 0 || nr >= n || nc < 0 || nc >= n) continue;
            const o = gs + nr * stride + nc;
            const b = buf[o];
            if (b & 20) {
              if (b & 16) return meetDist;
              buf[o] = 64;
              nxt[nLen++] = o | ((b & 128) << 24);
            }
          }
        }
      }
      const tmp = eCur;
      eCur = nxt;
      nxt = tmp;
      eLen = nLen;
      eDist++;
    }
  }
  return -1;
}

function solveBoard(buf) {
  let pos = 0, n = 0;
  while (pos < buf.length) {
    const ch = buf[pos++];
    if (ch === 10) break;
    if (ch >= 48 && ch <= 57) n = n * 10 + (ch - 48);
  }
  if (n < 2) return -1;

  const gs = pos;
  const stride = buf[gs + n] === 13 ? n + 2 : n + 1;
  const sAbs = buf.indexOf(83, gs);
  const eAbs = buf.indexOf(69, gs);
  if (sAbs === -1 || eAbs === -1) return -1;
  if (sAbs === eAbs) return 0;

  const sOff = sAbs - gs;
  const eOff = eAbs - gs;
  const sr = (sOff / stride) | 0;
  const sc = sOff - sr * stride;
  const er = (eOff / stride) | 0;
  const ec = eOff - er * stride;

  const dx = sr > er ? sr - er : er - sr;
  const dy = sc > ec ? sc - ec : ec - sc;
  if ((dx === 1 && dy === 2) || (dx === 2 && dy === 1)) return 1;

  if (!hasOpenMove(buf, gs, n, stride, sr, sc) || !hasOpenMove(buf, gs, n, stride, er, ec)) {
    return -1;
  }

  const zs = zeroSlackSearch(buf, gs, n, stride, sr, sc, er, ec, dx, dy);
  if (zs !== -2) return zs;

  return solveBidirectionalBFS(buf, gs, n, stride, sr, sc, er, ec);
}

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const inPrefix = inDir.endsWith('/') || inDir.endsWith('\\') ? inDir : inDir + '/';
const outPrefix = outDir.endsWith('/') || outDir.endsWith('\\') ? outDir : outDir + '/';
const entries = fs.readdirSync(inDir);

for (let i = 0; i < entries.length; i++) {
  const name = entries[i];
  if (!name.endsWith('.in')) continue;
  const inFd = fs.openSync(inPrefix + name, 'r');
  const sz = fs.fstatSync(inFd).size;
  const rawBuf = Buffer.allocUnsafeSlow(sz);
  let off = 0;
  while (off < sz) {
    const got = fs.readSync(inFd, rawBuf, off, sz - off, null);
    if (got <= 0) break;
    off += got;
  }
  fs.closeSync(inFd);

  const ans = solveBoard(off === sz ? rawBuf : rawBuf.subarray(0, off));
  const outFd = fs.openSync(outPrefix + name.slice(0, -3) + '.out', 'w');
  fs.writeSync(outFd, ans + '\n');
  fs.closeSync(outFd);
  break;
}

process.exit(0);
