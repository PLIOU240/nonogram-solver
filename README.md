# nonogram-solver

A nonogram solver written from scratch for the [make.fun competition "Build the best nonogram solver, 2 December 2026"](https://make.fun/competitions/nonogram-solver-01-run-20261202).

[![make.fun bounty](https://img.shields.io/badge/make.fun-bounty-blue)](https://make.fun/competitions/nonogram-solver-01-run-20261202)
[![Node 22](https://img.shields.io/badge/node-22-green)](https://nodejs.org)

## How it works

- **Line solving**: for every row and column, a DP over the clue blocks enumerates the feasible placements and forces the cells that agree in all of them.
- **Constraint propagation**: forced cells re-trigger the lines crossing them until a fixpoint.
- **Probing**: every still-unknown cell is tried both ways on a copy; a value that contradicts forces the opposite value. Probing is driven by a worklist, so a cell is only re-probed when its row or column changed.
- **Backtracking**: when probing stalls, the search branches on the cell whose probes forced the most, most-forcing value first.
- **Budgets are counts of work, never the clock**, so two runs write byte-identical output. A global work budget plus a per-puzzle cap keep the whole 10-puzzle set well inside the 60 s wall.

## Run

```sh
node main.ts
```

Reads `/input/<id>/puzzle.txt` for `i001`–`i010` and writes `/output/<id>/solution.txt` (`#` filled, `.` empty, one line per row).

## Practice score

600,000 / 1,000,000 on the kit practice set (6 of 10 puzzles solved; house baseline line-guess 1.0.0 scores 200,000). Whole practice run takes about 13 s.
