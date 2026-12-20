const fs = process.getBuiltinModule('node:fs');

const DR = [-2, -2, -1, -1, 1, 1, 2, 2];
const DC = [-1, 1, -2, 2, -2, 2, -1, 1];

// Exact infinite-board knight distance: 100% admissible and consistent (delta-f in {0, +2}).
function knightH(dx, dy) {
  if (dx < dy) {
    const t = dx;
    dx = dy;
    dy = t;
  }
  if (dx === 1 && dy === 0) return 3;
  if (dx === 2 && dy === 2) return 4;
  let h = (dx + 1) >> 1;
  const s = ((dx + dy + 2) * 10923) >> 15;
  if (s > h) h = s;
  return h + ((h ^ dx ^ dy) & 1);
}

function hasOpenMove(buf, gs, n, stride, r, c) {
  for (let k = 0; k < 8; k++) {
    const nr = r + DR[k];
    const nc = c + DC[k];
    if (nr >= 0 && nr < n && nc >= 0 && nc < n && (buf[gs + nr * stride + nc] & 4) !== 0) {
      return true;
    }
  }
  return false;
}

// Engine 1: Compact 0-2 Bucket Parity Dial A* directly on raw Buffer (zero bitboard pack cost).
// For '.' (46): bit 0 (1) = inCur, bit 4 (16) = inNext, bit 7 (128) = closed.
// Restores all touched bytes on abort so Engine 2 sees pristine input bytes.
function solveParityDialAStar(buf, gs, n, stride, sr, sc, er, ec, dx0, dy0) {
  const MAX_POPS = 2560;
  const maxCells = n * n;
  const CAP = maxCells < 8192 ? (maxCells + 16) : 8192;
  const MAX_VIS = maxCells < 16384 ? (maxCells + 16) : 16384;

  let curB = new Int32Array(CAP);
  let nxtB = new Int32Array(CAP);
  const vis = new Int32Array(MAX_VIS);

  const sPack = (sr << 11) | sc;
  const sAbs = gs + sr * stride + sc;
  buf[sAbs] |= 128;

  let curF = knightH(dx0, dy0);
  let curLen = 1;
  let nxtLen = 0;
  let vLen = 0;
  let pops = 0;
  curB[0] = sPack;

  while (true) {
    if (curLen === 0) {
      if (nxtLen === 0) {
        buf[sAbs] = 83;
        for (let i = 0; i < vLen; i++) buf[vis[i]] = 46;
        return -1;
      }
      const tmp = curB;
      curB = nxtB;
      nxtB = tmp;
      curLen = nxtLen;
      nxtLen = 0;
      curF += 2;
    }

    const u = curB[--curLen];
    const r = u >>> 11;
    const c = u & 2047;
    if (u !== sPack) {
      const uOff = gs + r * stride + c;
      if (buf[uOff] >= 128) continue;
      buf[uOff] |= 128;
    }

    if (++pops > MAX_POPS || curLen + 8 >= CAP || nxtLen + 8 >= CAP || vLen + 8 >= MAX_VIS) {
      buf[sAbs] = 83;
      for (let i = 0; i < vLen; i++) buf[vis[i]] = 46;
      return -2;
    }

    const udx = r > er ? r - er : er - r;
    const udy = c > ec ? c - ec : ec - c;
    const hu = knightH(udx, udy);

    // Push target-directed moves last so LIFO curB expands straight across open boards.
    const sRow = r <= er ? 1 : -1;
    const sCol = c <= ec ? 1 : -1;
    let rA, cA, rB, cB;
    if (udx >= udy) {
      rA = sRow;
      cA = sCol + sCol;
      rB = sRow + sRow;
      cB = sCol;
    } else {
      rA = sRow + sRow;
      cA = sCol;
      rB = sRow;
      cB = sCol + sCol;
    }

    for (let k = 0; k < 10; k++) {
      let nr, nc;
      if (k === 8) {
        nr = r + rA;
        nc = c + cA;
      } else if (k === 9) {
        nr = r + rB;
        nc = c + cB;
      } else {
        nr = r + DR[k];
        nc = c + DC[k];
        if ((nr === r + rA && nc === c + cA) || (nr === r + rB && nc === c + cB)) continue;
      }
      if (nr < 0 || nr >= n || nc < 0 || nc >= n) continue;
      if (nr === er && nc === ec) return curF;

      const o = gs + nr * stride + nc;
      const b = buf[o];
      if (b >= 128 || (b & 4) === 0) continue;

      const ndx = nr > er ? nr - er : er - nr;
      const ndy = nc > ec ? nc - ec : ec - nc;
      const hv = knightH(ndx, ndy);
      const pack = (nr << 11) | nc;

      if (hv < hu) {
        if ((b & 1) !== 0) continue;
        if ((b & 16) === 0) vis[vLen++] = o;
        buf[o] = b | 1;
        curB[curLen++] = pack;
      } else {
        if ((b & 17) !== 0) continue;
        vis[vLen++] = o;
        buf[o] = b | 16;
        nxtB[nxtLen++] = pack;
      }
    }
  }
}

// Fast small-component check directly on raw Buffer (catches walled/sealed pockets in <0.02 ms
// without allocating or packing the 4x8 bitboard).
function probeSmallComponent(buf, gs, n, stride, rr, rc, tr, tc) {
  const LIMIT = 512;
  const q = new Int32Array(LIMIT + 8);
  const vis = new Int32Array(LIMIT + 8);
  const startOff = gs + rr * stride + rc;
  const targetOff = gs + tr * stride + tc;
  buf[startOff] |= 128;
  vis[0] = startOff;
  q[0] = (rr << 11) | rc;
  let head = 0;
  let tail = 1;
  let vLen = 1;

  while (head < tail) {
    const u = q[head++];
    const r = u >>> 11;
    const c = u & 2047;
    for (let k = 0; k < 8; k++) {
      const nr = r + DR[k];
      const nc = c + DC[k];
      if (nr < 0 || nr >= n || nc < 0 || nc >= n) continue;
      const o = gs + nr * stride + nc;
      if (o === targetOff) {
        for (let i = 0; i < vLen; i++) buf[vis[i]] &= 127;
        return 0; // reachable, let exact solver compute distance
      }
      const b = buf[o];
      if (b >= 128 || (b & 4) === 0) continue;
      if (tail >= LIMIT) {
        for (let i = 0; i < vLen; i++) buf[vis[i]] &= 127;
        return 0; // component larger than probe limit
      }
      buf[o] = b | 128;
      vis[vLen++] = o;
      q[tail++] = (nr << 11) | nc;
    }
  }
  for (let i = 0; i < vLen; i++) buf[vis[i]] &= 127;
  return -1; // component exhausted without reaching target
}

// Engine 2: 4x8 2D-Tile SWAR Bitboard Bidirectional BFS.
// Each Uint32 holds a 4-row x 8-col tile: byte k is row k, bit c is col c.
// Uses unvisited-open bitboards (remS, remE) so each neighbor checks 1 array first (fresh = m & myRem[t]),
// and pads 1 zero tile border on all 4 sides so every knight move stays strictly in-bounds.
function solveTileBitboardBFS(buf, gs, n, stride, sr, sc, er, ec) {
  const TW = (n + 7) >>> 3;
  const TH = (n + 3) >>> 2;
  const TWP = TW + 2;
  const total = (TH + 2) * TWP;

  const remS = new Uint32Array(total);
  const remE = new Uint32Array(total);
  let sCur = new Uint32Array(total);
  let eCur = new Uint32Array(total);
  let nxt = new Uint32Array(total);
  let sList = new Int32Array(total);
  let eList = new Int32Array(total);
  let nxtList = new Int32Array(total);

  // Branchless unaligned SWAR bit-packing of '.' (bit 2 set) into 4x8 tiles.
  const canU32 = (buf.byteOffset & 3) === 0;
  const u32 = canU32 ? new Uint32Array(buf.buffer, buf.byteOffset, buf.byteLength >>> 2) : null;
  const u32End = canU32 ? (u32.length << 2) : 0;
  const fullTW = n >>> 3;
  const remC = n & 7;
  const rowSpan = fullTW << 3;

  for (let r = 0; r < n; r++) {
    const tr = (r >>> 2) + 1;
    const subSh = (r & 3) << 3;
    let outIdx = tr * TWP + 1;
    let p = gs + r * stride;

    if (canU32 && p + rowSpan + 4 <= u32End) {
      if ((p & 3) === 0) {
        let q = p >>> 2;
        for (let tw = 0; tw < fullTW; tw++) {
          const m0 = Math.imul((u32[q] >>> 2) & 0x01010101, 0x01020408) >>> 24;
          const m1 = Math.imul((u32[q + 1] >>> 2) & 0x01010101, 0x01020408) >>> 24;
          remS[outIdx++] |= (m0 | (m1 << 4)) << subSh;
          q += 2;
        }
      } else {
        const sh = (p & 3) << 3;
        const rsh = 32 - sh;
        let q = p >>> 2;
        let prev = u32[q];
        for (let tw = 0; tw < fullTW; tw++) {
          let a = u32[q + 1];
          let v = (prev >>> sh) | (a << rsh);
          const m0 = Math.imul((v >>> 2) & 0x01010101, 0x01020408) >>> 24;
          prev = a;
          a = u32[q + 2];
          v = (prev >>> sh) | (a << rsh);
          const m1 = Math.imul((v >>> 2) & 0x01010101, 0x01020408) >>> 24;
          prev = a;
          remS[outIdx++] |= (m0 | (m1 << 4)) << subSh;
          q += 2;
        }
      }
      if (remC) {
        let w = 0;
        const rp = p + rowSpan;
        for (let b = 0; b < remC; b++) w |= ((buf[rp + b] & 4) >>> 2) << b;
        remS[outIdx] |= w << subSh;
      }
    } else {
      for (let tw = 0; tw < fullTW; tw++) {
        let w = 0;
        for (let b = 0; b < 8; b++) w |= ((buf[p + b] & 4) >>> 2) << b;
        remS[outIdx++] |= w << subSh;
        p += 8;
      }
      if (remC) {
        let w = 0;
        for (let b = 0; b < remC; b++) w |= ((buf[p + b] & 4) >>> 2) << b;
        remS[outIdx] |= w << subSh;
      }
    }
  }

  const sIdx = ((sr >>> 2) + 1) * TWP + (sc >>> 3) + 1;
  const sBit = 1 << (((sr & 3) << 3) | (sc & 7));
  const eIdx = ((er >>> 2) + 1) * TWP + (ec >>> 3) + 1;
  const eBit = 1 << (((er & 3) << 3) | (ec & 7));
  remS[sIdx] |= sBit;
  remS[eIdx] |= eBit;
  remE.set(remS);

  remS[sIdx] ^= sBit;
  sCur[sIdx] = sBit;
  sList[0] = sIdx;
  let sLen = 1;
  let sDist = 0;

  remE[eIdx] ^= eBit;
  eCur[eIdx] = eBit;
  eList[0] = eIdx;
  let eLen = 1;
  let eDist = 0;

  while (sLen > 0 && eLen > 0) {
    const meetDist = sDist + eDist + 1;
    const expandS = sLen <= eLen;
    const cur = expandS ? sCur : eCur;
    const curList = expandS ? sList : eList;
    const curLen = expandS ? sLen : eLen;
    const myRem = expandS ? remS : remE;
    const otherRem = expandS ? remE : remS;
    let nxtLen = 0;

    for (let i = 0; i < curLen; i++) {
      const idx = curList[i];
      const v = cur[idx];
      cur[idx] = 0;

      const h1 = ((v & 0xFEFEFEFE) >>> 1) | ((v & 0x7F7F7F7F) << 1);
      const h2 = ((v & 0xFCFCFCFC) >>> 2) | ((v & 0x3F3F3F3F) << 2);

      // Center tile (idx)
      let m = (h1 << 16) | (h1 >>> 16) | (h2 << 8) | (h2 >>> 8);
      if (m) {
        const fresh = m & myRem[idx];
        if (fresh) {
          if (fresh & ~otherRem[idx]) return meetDist;
          myRem[idx] ^= fresh;
          if (nxt[idx] === 0) nxtList[nxtLen++] = idx;
          nxt[idx] |= fresh;
        }
      }
      // Tile UP (idx - TWP)
      m = (h1 << 16) | (h2 << 24);
      if (m) {
        const t = idx - TWP;
        const fresh = m & myRem[t];
        if (fresh) {
          if (fresh & ~otherRem[t]) return meetDist;
          myRem[t] ^= fresh;
          if (nxt[t] === 0) nxtList[nxtLen++] = t;
          nxt[t] |= fresh;
        }
      }
      // Tile DOWN (idx + TWP)
      m = (h1 >>> 16) | (h2 >>> 24);
      if (m) {
        const t = idx + TWP;
        const fresh = m & myRem[t];
        if (fresh) {
          if (fresh & ~otherRem[t]) return meetDist;
          myRem[t] ^= fresh;
          if (nxt[t] === 0) nxtList[nxtLen++] = t;
          nxt[t] |= fresh;
        }
      }

      // Horizontal spills to LEFT column of tiles (idx - 1)
      const h1L = (v & 0x01010101) << 7;
      const h2L = (v & 0x03030303) << 6;
      if (h1L | h2L) {
        m = (h1L << 16) | (h1L >>> 16) | (h2L << 8) | (h2L >>> 8);
        if (m) {
          const t = idx - 1;
          const fresh = m & myRem[t];
          if (fresh) {
            if (fresh & ~otherRem[t]) return meetDist;
            myRem[t] ^= fresh;
            if (nxt[t] === 0) nxtList[nxtLen++] = t;
            nxt[t] |= fresh;
          }
        }
        m = (h1L << 16) | (h2L << 24);
        if (m) {
          const t = idx - TWP - 1;
          const fresh = m & myRem[t];
          if (fresh) {
            if (fresh & ~otherRem[t]) return meetDist;
            myRem[t] ^= fresh;
            if (nxt[t] === 0) nxtList[nxtLen++] = t;
            nxt[t] |= fresh;
          }
        }
        m = (h1L >>> 16) | (h2L >>> 24);
        if (m) {
          const t = idx + TWP - 1;
          const fresh = m & myRem[t];
          if (fresh) {
            if (fresh & ~otherRem[t]) return meetDist;
            myRem[t] ^= fresh;
            if (nxt[t] === 0) nxtList[nxtLen++] = t;
            nxt[t] |= fresh;
          }
        }
      }

      // Horizontal spills to RIGHT column of tiles (idx + 1)
      const h1R = (v & 0x80808080) >>> 7;
      const h2R = (v & 0xC0C0C0C0) >>> 6;
      if (h1R | h2R) {
        m = (h1R << 16) | (h1R >>> 16) | (h2R << 8) | (h2R >>> 8);
        if (m) {
          const t = idx + 1;
          const fresh = m & myRem[t];
          if (fresh) {
            if (fresh & ~otherRem[t]) return meetDist;
            myRem[t] ^= fresh;
            if (nxt[t] === 0) nxtList[nxtLen++] = t;
            nxt[t] |= fresh;
          }
        }
        m = (h1R << 16) | (h2R << 24);
        if (m) {
          const t = idx - TWP + 1;
          const fresh = m & myRem[t];
          if (fresh) {
            if (fresh & ~otherRem[t]) return meetDist;
            myRem[t] ^= fresh;
            if (nxt[t] === 0) nxtList[nxtLen++] = t;
            nxt[t] |= fresh;
          }
        }
        m = (h1R >>> 16) | (h2R >>> 24);
        if (m) {
          const t = idx + TWP + 1;
          const fresh = m & myRem[t];
          if (fresh) {
            if (fresh & ~otherRem[t]) return meetDist;
            myRem[t] ^= fresh;
            if (nxt[t] === 0) nxtList[nxtLen++] = t;
            nxt[t] |= fresh;
          }
        }
      }
    }

    if (expandS) {
      const tmp = sCur;
      sCur = nxt;
      nxt = tmp;
      const tl = sList;
      sList = nxtList;
      nxtList = tl;
      sLen = nxtLen;
      sDist++;
    } else {
      const tmp = eCur;
      eCur = nxt;
      nxt = tmp;
      const tl = eList;
      eList = nxtList;
      nxtList = tl;
      eLen = nxtLen;
      eDist++;
    }
  }

  return -1;
}

function solveBoard(buf) {
  let pos = 0;
  let n = 0;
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

  const astar = solveParityDialAStar(buf, gs, n, stride, sr, sc, er, ec, dx, dy);
  if (astar !== -2) return astar;

  if (n >= 64 && probeSmallComponent(buf, gs, n, stride, er, ec, sr, sc) === -1) {
    return -1;
  }

  return solveTileBitboardBFS(buf, gs, n, stride, sr, sc, er, ec);
}

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const inPrefix = inDir.endsWith('/') || inDir.endsWith('\\') ? inDir : inDir + '/';
const outPrefix = outDir.endsWith('/') || outDir.endsWith('\\') ? outDir : outDir + '/';
const entries = fs.readdirSync(inDir);

for (let i = 0; i < entries.length; i++) {
  const name = entries[i];
  if (!name.endsWith('.in')) continue;
  const ans = solveBoard(fs.readFileSync(inPrefix + name));
  fs.writeFileSync(outPrefix + name.slice(0, -3) + '.out', ans + '\n');
  break;
}
