'use strict';
module.exports = function bfs4x8(buf, gs, n, st, sr, sc, er, ec) {
  const TW = (n + 7) >>> 3, TH = (n + 3) >>> 2, TWP = TW + 2, tot = (TH + 2) * TWP;
  const ab = new ArrayBuffer(tot * 20);
  const remS = new Uint32Array(ab, 0, tot);
  const remE = new Uint32Array(ab, tot << 2, tot);
  let sC = new Uint32Array(ab, tot << 3, tot);
  let eC = new Uint32Array(ab, tot * 12, tot);
  let nx = new Uint32Array(ab, tot << 4, tot);
  let sL = new Int32Array(tot), eL = new Int32Array(tot), nL = new Int32Array(tot);
  const can = (buf.byteOffset & 3) === 0;
  const u32 = can ? new Uint32Array(buf.buffer, buf.byteOffset, buf.byteLength >>> 2) : null;
  const uEnd = can ? (u32.length << 2) : 0;
  const fTW = n >>> 3, remC = n & 7, span = fTW << 3;
  const M = 0x01010101, K = 0x01020408;

  for (let r = 0; r < n; r++) {
    const shR = (r & 3) << 3;
    let oi = ((r >>> 2) + 1) * TWP + 1, p = gs + r * st;
    if (can && p + span + 4 <= uEnd) {
      if ((p & 3) === 0) {
        for (let q = p >>> 2, e = q + (fTW << 1); q < e; q += 2) {
          remS[oi++] |= ((Math.imul((u32[q] >>> 2) & M, K) >>> 24) |
            ((Math.imul((u32[q + 1] >>> 2) & M, K) >>> 24) << 4)) << shR;
        }
      } else {
        const sh = (p & 3) << 3, rs = 32 - sh;
        let q = p >>> 2, pv = u32[q];
        for (let tw = 0; tw < fTW; tw++, q += 2) {
          let a = u32[q + 1]; const m0 = Math.imul((((pv >>> sh) | (a << rs)) >>> 2) & M, K) >>> 24; pv = a;
          a = u32[q + 2]; const m1 = Math.imul((((pv >>> sh) | (a << rs)) >>> 2) & M, K) >>> 24; pv = a;
          remS[oi++] |= (m0 | (m1 << 4)) << shR;
        }
      }
      if (remC) {
        let w = 0;
        for (let b = 0, rp = p + span; b < remC; b++) w |= ((buf[rp + b] & 4) >>> 2) << b;
        remS[oi] |= w << shR;
      }
    } else {
      for (let tw = 0; tw < fTW; tw++, p += 8) {
        let w = 0;
        for (let b = 0; b < 8; b++) w |= ((buf[p + b] & 4) >>> 2) << b;
        remS[oi++] |= w << shR;
      }
      if (remC) {
        let w = 0;
        for (let b = 0; b < remC; b++) w |= ((buf[p + b] & 4) >>> 2) << b;
        remS[oi] |= w << shR;
      }
    }
  }

  const sI = ((sr >>> 2) + 1) * TWP + (sc >>> 3) + 1, sB = 1 << (((sr & 3) << 3) | (sc & 7));
  const eI = ((er >>> 2) + 1) * TWP + (ec >>> 3) + 1, eB = 1 << (((er & 3) << 3) | (ec & 7));
  remS[sI] |= sB; remS[eI] |= eB;
  remE.set(remS);
  remS[sI] ^= sB; sC[sI] = sB; sL[0] = sI; let sLen = 1, sD = 0;
  remE[eI] ^= eB; eC[eI] = eB; eL[0] = eI; let eLen = 1, eD = 0;

  while (sLen > 0 && eLen > 0) {
    const md = sD + eD + 1, exS = sLen <= eLen;
    const cur = exS ? sC : eC, cL = exS ? sL : eL, cN = exS ? sLen : eLen;
    const myR = exS ? remS : remE, otR = exS ? remE : remS;
    let nN = 0;
    for (let i = 0; i < cN; i++) {
      const x = cL[i], v = cur[x]; cur[x] = 0;
      const h1 = ((v & 0xFEFEFEFE) >>> 1) | ((v & 0x7F7F7F7F) << 1);
      const h2 = ((v & 0xFCFCFCFC) >>> 2) | ((v & 0x3F3F3F3F) << 2);
      const xU = x - TWP, xD = x + TWP;
      let m, t, f;
      if ((m = (h1 << 16) | (h1 >>> 16) | (h2 << 8) | (h2 >>> 8)) && (f = m & myR[x])) {
        if (f & ~otR[x]) return md; myR[x] ^= f; if (!nx[x]) nL[nN++] = x; nx[x] |= f;
      }
      if ((m = (h1 << 16) | (h2 << 24)) && (f = m & myR[xU])) {
        if (f & ~otR[xU]) return md; myR[xU] ^= f; if (!nx[xU]) nL[nN++] = xU; nx[xU] |= f;
      }
      if ((m = (h1 >>> 16) | (h2 >>> 24)) && (f = m & myR[xD])) {
        if (f & ~otR[xD]) return md; myR[xD] ^= f; if (!nx[xD]) nL[nN++] = xD; nx[xD] |= f;
      }
      const h1L = (v & 0x01010101) << 7, h2L = (v & 0x03030303) << 6;
      if (h1L | h2L) {
        if ((m = (h1L << 16) | (h1L >>> 16) | (h2L << 8) | (h2L >>> 8)) && (f = m & myR[t = x - 1])) {
          if (f & ~otR[t]) return md; myR[t] ^= f; if (!nx[t]) nL[nN++] = t; nx[t] |= f;
        }
        if ((m = (h1L << 16) | (h2L << 24)) && (f = m & myR[t = xU - 1])) {
          if (f & ~otR[t]) return md; myR[t] ^= f; if (!nx[t]) nL[nN++] = t; nx[t] |= f;
        }
        if ((m = (h1L >>> 16) | (h2L >>> 24)) && (f = m & myR[t = xD - 1])) {
          if (f & ~otR[t]) return md; myR[t] ^= f; if (!nx[t]) nL[nN++] = t; nx[t] |= f;
        }
      }
      const h1R = (v & 0x80808080) >>> 7, h2R = (v & 0xC0C0C0C0) >>> 6;
      if (h1R | h2R) {
        if ((m = (h1R << 16) | (h1R >>> 16) | (h2R << 8) | (h2R >>> 8)) && (f = m & myR[t = x + 1])) {
          if (f & ~otR[t]) return md; myR[t] ^= f; if (!nx[t]) nL[nN++] = t; nx[t] |= f;
        }
        if ((m = (h1R << 16) | (h2R << 24)) && (f = m & myR[t = xU + 1])) {
          if (f & ~otR[t]) return md; myR[t] ^= f; if (!nx[t]) nL[nN++] = t; nx[t] |= f;
        }
        if ((m = (h1R >>> 16) | (h2R >>> 24)) && (f = m & myR[t = xD + 1])) {
          if (f & ~otR[t]) return md; myR[t] ^= f; if (!nx[t]) nL[nN++] = t; nx[t] |= f;
        }
      }
    }
    if (exS) { let x = sC; sC = nx; nx = x; x = sL; sL = nL; nL = x; sLen = nN; sD++; }
    else { let x = eC; eC = nx; nx = x; x = eL; eL = nL; nL = x; eLen = nN; eD++; }
  }
  return -1;
};
