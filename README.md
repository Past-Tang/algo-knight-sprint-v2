# algo-knight-sprint-v2

[![make.fun bounty](https://make.fun/badge/u-lively-lynx-61-5453-knight-moves-sprint-650de016.svg)](https://make.fun/bounty/u-lively-lynx-61-5453-knight-moves-sprint-650de016)
[![rank](https://make.fun/badge/u-lively-lynx-61-5453-knight-moves-sprint-650de016/Past-Tang/algo-knight-sprint-v2/rank.svg)](https://make.fun/bounty/u-lively-lynx-61-5453-knight-moves-sprint-650de016)
[![reward](https://make.fun/badge/u-lively-lynx-61-5453-knight-moves-sprint-650de016/Past-Tang/algo-knight-sprint-v2/reward.svg)](https://make.fun/bounty/u-lively-lynx-61-5453-knight-moves-sprint-650de016)

Exact minimum knight-moves solver (`S -> E` on `N × N` blocked grids, `2 <= N <= 2000`) in Node.js 22 for [Knight Moves Sprint](https://make.fun/bounty/u-lively-lynx-61-5453-knight-moves-sprint-650de016).

## Architecture & Optimizations

1. **Minimal `amaro` TypeScript Stripper Overhead (`main.ts` -> `solver.cjs`)**
   - Keeps `main.ts` to a 1-line CJS handoff (`require('./solver.cjs');`) so Node 22's built-in `amaro` SWC-WASM TypeScript parser only touches 24 bytes instead of parsing the entire solver AST in WebAssembly on every container start.
2. **Centerline Zero-Slack (`f === hp0`) Admissible Parity-Tight DFS**
   - Uses the exact admissible parity-tight knight lower bound $h_p(\Delta r, \Delta c)$ (computed division-free via fixed-point `((dx + dy + 2) * 10923) >> 15`) with in-place bit-7 (`| 128`) visited marking to solve `open` and `edge-to-edge` boards in `< 0.1 ms`, cleanly restoring bit 7 after 64 stalls on obstructed mazes.
3. **Zero-Alloc In-Place Bidirectional Smaller-Frontier Raw-Buffer BFS (`S <-> E`)**
   - Exploits the exact ASCII bit layout of `'.'` (`46`, bit 2 = `4`), `'#'` (`35`), and `'\n'` (`10`): neither `'#'`, `'\n'`, nor `'.'` sets bit 4 (`16`) or bit 6 (`64`), allowing `S`-visited cells to be marked `16` and `E`-visited cells `64` directly inside the raw file `Buffer` with zero grid copy and zero distance array (exact past `65,535` moves).
   - Always expands whichever frontier is smaller (`sLen <= eLen`) into a single shared `Int32Array` scratch buffer (`3` typed arrays total), using a single bitmask check (`b & 68` from `S`, `b & 20` from `E`) and 2-cell border sign-tagging (`(b & 128) << 24`) so 99.5% of interior expansions execute zero bounds checks and zero coordinate divisions.
4. **Native C++ `readFileSync` Slab I/O & Zero-Teardown `process.exit(0)`**
   - Reads directly into a single raw `Buffer` via Node's native C++ `fs.readFileSync` path and exits immediately via `process.exit(0)` to bypass V8/libuv teardown and buffer GC overhead.

## Usage

```bash
MAKEFUN_INPUT_DIR=/input MAKEFUN_OUTPUT_DIR=/output node main.ts
```

## License

MIT (`SPDX-License-Identifier: MIT`). See [LICENSE](LICENSE).
