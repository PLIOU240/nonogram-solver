// Nonogram solver — written from scratch for make.fun
// nonogram-solver-01-run-20261202.
//
// Method: per-line DP enumeration (feasible placements from the clues
// and the cells already known) + constraint propagation over all rows
// and columns + probing (try both values of a cell, force the other
// when one contradicts) + deterministic depth-first backtracking.
// Probing is driven by a worklist: a cell is only re-probed when a
// cell in its row or column changed, so a cascade costs work in
// proportion to what it forces, not to the size of the grid.
// No wall-clock use anywhere: every budget is a count of work, so two
// runs write identical bytes.
//
// Input : /input/<id>/puzzle.txt  (width height, then row clues, then
//         column clues; a clue line of "0" or empty means no blocks)
// Output: /output/<id>/solution.txt ('#' filled, '.' empty, one line
//         per row, newline after every line)

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

const UNKNOWN = 0;
const EMPTY = 1;
const FILLED = 2;

const IDS: string[] = [
  "i001", "i002", "i003", "i004", "i005",
  "i006", "i007", "i008", "i009", "i010",
];

// ---------------------------------------------------------------- parsing

interface Puzzle {
  w: number;
  h: number;
  rows: number[][];
  cols: number[][];
}

function parsePuzzle(text: string): Puzzle {
  const lines: string[] = text.split("\n");
  const head: string[] = lines[0].trim().split(/\s+/);
  const w: number = parseInt(head[0], 10);
  const h: number = parseInt(head[1], 10);
  const clues: number[][] = [];
  for (let i = 1; i < lines.length; i++) {
    const t: string = lines[i].trim();
    if (t === "" || t === "0") {
      clues.push([]);
    } else {
      clues.push(t.split(/\s+/).map((s: string): number => parseInt(s, 10)));
    }
  }
  while (clues.length < h + w) clues.push([]);
  return { w, h, rows: clues.slice(0, h), cols: clues.slice(h, h + w) };
}

// ------------------------------------------------------- line DP solving
//
// solveLine analyses one row/column of length n whose current cells are
// in `line` (UNKNOWN/EMPTY/FILLED). It writes the forced value of every
// cell into `out` (UNKNOWN where not forced) and returns the number of
// newly forced cells, or -1 when no placement fits the known cells.
// All scratch arrays are reused across calls (no allocation per call).
//
// Feasibility uses two DP tables:
//   fwd[i][j]: first j blocks fit in cells [0, i)
//   bwd[i][j]: last j blocks fit in cells [i, n)
// A cell can be empty iff some split of the blocks puts it in a gap;
// it can be filled iff some block covers it with feasible flanks.

const MAXN = 128;
const MAXK = 64;
const SCRATCH: {
  fwd: Uint8Array;
  bwd: Uint8Array;
  emptyPref: Int32Array;
  canEmpty: Uint8Array;
  diff: Int32Array;
} = {
  fwd: new Uint8Array((MAXN + 1) * (MAXK + 1)),
  bwd: new Uint8Array((MAXN + 1) * (MAXK + 1)),
  emptyPref: new Int32Array(MAXN + 1),
  canEmpty: new Uint8Array(MAXN),
  diff: new Int32Array(MAXN + 1),
};

function solveLine(
  clues: number[],
  n: number,
  line: Uint8Array,
  out: Uint8Array,
): number {
  const k: number = clues.length;
  const W: number = k + 1;
  const { fwd, bwd, emptyPref, canEmpty, diff } = SCRATCH;

  for (let i = 0; i < n; i++) emptyPref[i + 1] = emptyPref[i] + (line[i] === EMPTY ? 1 : 0);

  fwd[0] = 1;
  for (let j = 1; j <= k; j++) fwd[j] = 0;
  for (let i = 1; i <= n; i++) {
    fwd[i * W] = fwd[(i - 1) * W] === 1 && line[i - 1] !== FILLED ? 1 : 0;
  }
  for (let j = 1; j <= k; j++) {
    const b: number = clues[j - 1];
    for (let i = 1; i <= n; i++) {
      let ok = 0;
      if (fwd[(i - 1) * W + j] === 1 && line[i - 1] !== FILLED) ok = 1;
      if (ok === 0 && i >= b) {
        const s: number = i - b;
        const before: number = s > 0 ? s - 1 : 0;
        if (
          emptyPref[s + b] - emptyPref[s] === 0 &&
          (s === 0 || line[s - 1] !== FILLED) &&
          fwd[before * W + (j - 1)] === 1
        ) {
          ok = 1;
        }
      }
      fwd[i * W + j] = ok;
    }
  }
  if (fwd[n * W + k] !== 1) return -1;

  bwd[n * W] = 1;
  for (let j = 1; j <= k; j++) bwd[n * W + j] = 0;
  for (let i = n - 1; i >= 0; i--) {
    bwd[i * W] = bwd[(i + 1) * W] === 1 && line[i] !== FILLED ? 1 : 0;
  }
  for (let j = 1; j <= k; j++) {
    const b: number = clues[k - j];
    for (let i = n - 1; i >= 0; i--) {
      let ok = 0;
      if (bwd[(i + 1) * W + j] === 1 && line[i] !== FILLED) ok = 1;
      if (ok === 0 && i + b <= n) {
        const after: number = i + b < n ? i + b + 1 : n;
        if (
          emptyPref[i + b] - emptyPref[i] === 0 &&
          (i + b === n || line[i + b] !== FILLED) &&
          bwd[after * W + (j - 1)] === 1
        ) {
          ok = 1;
        }
      }
      bwd[i * W + j] = ok;
    }
  }

  // canEmpty[p]: some j with first j blocks in [0, p), rest in (p, n).
  for (let p = 0; p < n; p++) {
    let ce = 0;
    for (let j = 0; j <= k; j++) {
      if (fwd[p * W + j] === 1 && bwd[(p + 1) * W + (k - j)] === 1) {
        ce = 1;
        break;
      }
    }
    canEmpty[p] = ce;
  }

  // canFilled via difference array: every feasible placement of a
  // block adds +1 over its span; a cell is fillable iff its running
  // sum is > 0.
  for (let i = 0; i <= n; i++) diff[i] = 0;
  for (let j = 0; j < k; j++) {
    const b: number = clues[j];
    for (let s = 0; s + b <= n; s++) {
      const before: number = s > 0 ? s - 1 : 0;
      const after: number = s + b < n ? s + b + 1 : n;
      if (
        emptyPref[s + b] - emptyPref[s] === 0 &&
        (s === 0 || line[s - 1] !== FILLED) &&
        (s + b === n || line[s + b] !== FILLED) &&
        fwd[before * W + j] === 1 &&
        bwd[after * W + (k - j - 1)] === 1
      ) {
        diff[s]++;
        diff[s + b]--;
      }
    }
  }

  let forced = 0;
  let run = 0;
  for (let p = 0; p < n; p++) {
    run += diff[p];
    const cf: number = run > 0 ? 1 : 0;
    const ce: number = canEmpty[p];
    if (ce === 0 && cf === 0) return -1;
    if (cf === 1 && ce === 0) {
      out[p] = FILLED;
      if (line[p] === UNKNOWN) forced++;
    } else if (ce === 1 && cf === 0) {
      out[p] = EMPTY;
      if (line[p] === UNKNOWN) forced++;
    } else {
      out[p] = line[p];
    }
  }
  return forced;
}

// ------------------------------------------------------------ propagation

// Work budget, counted in line-solve calls (deterministic, never the
// clock). The global cap keeps the whole run well inside the 60 s
// wall even on a slower grader; the per-puzzle cap stops one hard
// puzzle from eating the share of the puzzles after it.
const GLOBAL_BUDGET = 450000;
const PER_PUZZLE_CAP = 100000;
let WORK_BUDGET = GLOBAL_BUDGET;
let workUsed = 0;
let searchNodes = 0;

class Solver {
  w: number;
  h: number;
  rows: number[][];
  cols: number[][];
  grid: Uint8Array; // h*w, UNKNOWN/EMPTY/FILLED
  unknown: number;
  dirty: Uint8Array; // 1 = cell needs (re-)probing
  dirtyQ: number[];
  dirtyHead: number;
  bestBranchIdx: number;
  bestBranchFirst: number;
  bestBranchScore: number;

  constructor(p: Puzzle) {
    this.w = p.w;
    this.h = p.h;
    this.rows = p.rows;
    this.cols = p.cols;
    this.grid = new Uint8Array(p.w * p.h);
    this.unknown = p.w * p.h;
    this.dirty = new Uint8Array(p.w * p.h);
    this.dirtyQ = [];
    this.dirtyHead = 0;
    this.bestBranchIdx = -1;
    this.bestBranchFirst = FILLED;
    this.bestBranchScore = -1;
  }

  clone(copyDirty: boolean): Solver {
    const s: Solver = Object.create(Solver.prototype) as Solver;
    s.w = this.w;
    s.h = this.h;
    s.rows = this.rows;
    s.cols = this.cols;
    s.grid = new Uint8Array(this.grid);
    s.unknown = this.unknown;
    if (copyDirty) {
      s.dirty = new Uint8Array(this.dirty);
      s.dirtyQ = this.dirtyQ.slice(this.dirtyHead);
      s.dirtyHead = 0;
    } else {
      // Probe clones never touch the dirty worklist (their propagate
      // runs with trackDirty=false and cascade is never called on
      // them), so no dirty state is needed here.
      s.dirty = new Uint8Array(0);
      s.dirtyQ = [];
      s.dirtyHead = 0;
    }
    s.bestBranchIdx = -1;
    s.bestBranchFirst = FILLED;
    s.bestBranchScore = -1;
    return s;
  }

  // Mark every unknown cell in idx's row and column as needing probing.
  dirtyAround(idx: number): void {
    const r: number = Math.floor(idx / this.w);
    const c: number = idx % this.w;
    for (let cc = 0; cc < this.w; cc++) {
      const i: number = r * this.w + cc;
      if (this.grid[i] === UNKNOWN && this.dirty[i] === 0) {
        this.dirty[i] = 1;
        this.dirtyQ.push(i);
      }
    }
    for (let rr = 0; rr < this.h; rr++) {
      const i: number = rr * this.w + c;
      if (this.grid[i] === UNKNOWN && this.dirty[i] === 0) {
        this.dirty[i] = 1;
        this.dirtyQ.push(i);
      }
    }
  }

  seedDirtyAll(): void {
    for (let i = 0; i < this.grid.length; i++) {
      if (this.grid[i] === UNKNOWN && this.dirty[i] === 0) {
        this.dirty[i] = 1;
        this.dirtyQ.push(i);
      }
    }
  }

  // Propagate until fixpoint. When seedRow/seedCol are given, only
  // those two lines start in the queue (incremental step after one
  // cell was set); otherwise every line is queued (root call).
  // When trackDirty is set, every cell this call forces dirties its
  // row and column for probing. Returns false on contradiction or
  // when the work budget runs out.
  propagate(seedRow: number = -1, seedCol: number = -1, trackDirty: boolean = false): boolean {
    const rowQ: number[] = [];
    const colQ: number[] = [];
    const inRow: Uint8Array = new Uint8Array(this.h);
    const inCol: Uint8Array = new Uint8Array(this.w);
    if (seedRow < 0) {
      for (let r = 0; r < this.h; r++) {
        rowQ.push(r);
        inRow[r] = 1;
      }
      for (let c = 0; c < this.w; c++) {
        colQ.push(c);
        inCol[c] = 1;
      }
    } else {
      rowQ.push(seedRow);
      inRow[seedRow] = 1;
      colQ.push(seedCol);
      inCol[seedCol] = 1;
    }
    const buf: Uint8Array = new Uint8Array(Math.max(this.w, this.h));
    const out: Uint8Array = new Uint8Array(Math.max(this.w, this.h));
    while (rowQ.length > 0 || colQ.length > 0) {
      while (rowQ.length > 0) {
        const r: number = rowQ.pop() as number;
        inRow[r] = 0;
        if (workUsed >= WORK_BUDGET) return false;
        for (let c = 0; c < this.w; c++) buf[c] = this.grid[r * this.w + c];
        workUsed++;
        if (solveLine(this.rows[r], this.w, buf, out) < 0) return false;
        for (let c = 0; c < this.w; c++) {
          const idx: number = r * this.w + c;
          if (this.grid[idx] === UNKNOWN && out[c] !== UNKNOWN) {
            this.grid[idx] = out[c];
            this.unknown--;
            if (trackDirty) this.dirtyAround(idx);
            if (inCol[c] === 0) {
              colQ.push(c);
              inCol[c] = 1;
            }
          }
        }
      }
      while (colQ.length > 0) {
        const c: number = colQ.pop() as number;
        inCol[c] = 0;
        if (workUsed >= WORK_BUDGET) return false;
        for (let r = 0; r < this.h; r++) buf[r] = this.grid[r * this.w + c];
        workUsed++;
        if (solveLine(this.cols[c], this.h, buf, out) < 0) return false;
        for (let r = 0; r < this.h; r++) {
          const idx: number = r * this.w + c;
          if (this.grid[idx] === UNKNOWN && out[r] !== UNKNOWN) {
            this.grid[idx] = out[r];
            this.unknown--;
            if (trackDirty) this.dirtyAround(idx);
            if (inRow[r] === 0) {
              rowQ.push(r);
              inRow[r] = 1;
            }
          }
        }
      }
    }
    return true;
  }

  isSolved(): boolean {
    return this.unknown === 0;
  }

  // Exhaustive probing to fixpoint over the worklist. A probe that
  // contradicts forces the opposite value (failed literal). While
  // probing, remember the cell whose probes forced the most, as the
  // branch candidate. Returns false on contradiction / budget out.
  cascade(): boolean {
    while (this.dirtyHead < this.dirtyQ.length) {
      if (this.dirtyHead > 10000 && this.dirtyHead * 2 > this.dirtyQ.length) {
        this.dirtyQ = this.dirtyQ.slice(this.dirtyHead);
        this.dirtyHead = 0;
      }
      const idx: number = this.dirtyQ[this.dirtyHead++];
      if (this.grid[idx] !== UNKNOWN || this.dirty[idx] === 0) continue;
      const r: number = Math.floor(idx / this.w);
      const c: number = idx % this.w;
      let contradF = false;
      let contradE = false;
      let forcedF = 0;
      let forcedE = 0;
      for (const v of [FILLED, EMPTY]) {
        const child: Solver = this.clone(false);
        child.grid[idx] = v;
        child.unknown--;
        const ok: boolean = child.propagate(r, c, false);
        if (!ok) {
          if (v === FILLED) contradF = true;
          else contradE = true;
        } else if (v === FILLED) {
          forcedF = this.unknown - child.unknown;
        } else {
          forcedE = this.unknown - child.unknown;
        }
        if (workUsed >= WORK_BUDGET) return false;
      }
      if (contradF && contradE) return false;
      if (contradF || contradE) {
        const v: number = contradF ? EMPTY : FILLED;
        this.grid[idx] = v;
        this.unknown--;
        this.dirty[idx] = 0;
        if (!this.propagate(r, c, true)) return false;
        continue;
      }
      this.dirty[idx] = 0;
      const score: number = Math.min(forcedF, forcedE) * 1000 + (forcedF + forcedE);
      if (score > this.bestBranchScore) {
        this.bestBranchScore = score;
        this.bestBranchIdx = idx;
        this.bestBranchFirst = forcedF >= forcedE ? FILLED : EMPTY;
      }
    }
    return true;
  }

  // Depth-first search: propagate, probe to fixpoint, branch.
  // propagate() and the dirty seeding are the caller's job before the
  // first call (solve()).
  search(): boolean {
    searchNodes++;
    if (!this.cascade()) return false;
    if (this.isSolved()) return true;

    // Branch cell: best probe candidate if still unknown, else the
    // first unknown cell of the most constrained line.
    let idx: number = -1;
    let first: number = FILLED;
    if (this.bestBranchIdx >= 0 && this.grid[this.bestBranchIdx] === UNKNOWN) {
      idx = this.bestBranchIdx;
      first = this.bestBranchFirst;
    } else {
      let bestCount = 1e9;
      for (let r = 0; r < this.h; r++) {
        let cnt = 0;
        let firstIdx = -1;
        for (let c = 0; c < this.w; c++) {
          if (this.grid[r * this.w + c] === UNKNOWN) {
            cnt++;
            if (firstIdx < 0) firstIdx = r * this.w + c;
          }
        }
        if (cnt > 0 && cnt < bestCount) {
          bestCount = cnt;
          idx = firstIdx;
        }
      }
      if (idx < 0) return false;
    }
    const r: number = Math.floor(idx / this.w);
    const c: number = idx % this.w;
    const other: number = first === FILLED ? EMPTY : FILLED;
    for (const v of [first, other]) {
      const child: Solver = this.clone(true);
      child.grid[idx] = v;
      child.unknown--;
      child.dirty[idx] = 0;
      child.dirtyAround(idx);
      if (!child.propagate(r, c, true)) continue;
      if (child.search()) {
        this.grid.set(child.grid);
        this.unknown = child.unknown;
        return true;
      }
      if (workUsed >= WORK_BUDGET) return false;
    }
    return false;
  }

  solve(): boolean {
    if (!this.propagate(-1, -1, true)) return false;
    this.seedDirtyAll();
    return this.search();
  }

  toText(): string {
    const lines: string[] = [];
    for (let r = 0; r < this.h; r++) {
      let s = "";
      for (let c = 0; c < this.w; c++) {
        s += this.grid[r * this.w + c] === FILLED ? "#" : ".";
      }
      lines.push(s);
    }
    return lines.join("\n") + "\n";
  }
}

// ------------------------------------------------------------------- main

function main(): void {
  for (const id of IDS) {
    let puzzle: Puzzle;
    try {
      puzzle = parsePuzzle(readFileSync(`/input/${id}/puzzle.txt`, "utf8"));
    } catch {
      continue;
    }
    // This puzzle may use at most PER_PUZZLE_CAP more work, and never
    // more than the global budget has left.
    WORK_BUDGET = Math.min(GLOBAL_BUDGET, workUsed + PER_PUZZLE_CAP);
    const solver: Solver = new Solver(puzzle);
    solver.solve();
    mkdirSync(`/output/${id}`, { recursive: true });
    writeFileSync(`/output/${id}/solution.txt`, solver.toText(), "utf8");
  }
}

main();
