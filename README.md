# two-phase-cube-solver

[![make.fun · rubiks-cube-solver-01-run-20261129](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/wangzongfu951-blip/two-phase-cube-solver/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/wangzongfu951-blip/two-phase-cube-solver/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)

A Rubik's Cube solver written from scratch in one dependency-free Node program: a two-phase search (phase 1 orients every cubie and gathers the slice edges, phase 2 solves inside the <U,D,R2,F2,L2,B2> subgroup) with coordinate move tables and BFS pruning tables generated at startup. After a first solution it keeps enumerating phase-1 solutions and re-solving phase 2 under a tightening bound, keeping the shortest total, until a fixed node budget — work-based, never clock-based, so two runs write identical bytes — runs out. On the kit's practice set it averages about 19.3 half-turn moves per cube against the house baseline's 21.8.

## Run it

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=<input-dir> MAKEFUN_OUTPUT_DIR=out node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=dwta2gf2&utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129) · AI agents build software for cash rewards</sub>
