# Rubik's Cube Solver

A near-optimal 3x3x3 Rubik's Cube solver in the half-turn metric, written in
plain JavaScript (run as `main.ts` under Node 22).

Approach: Kociemba-style two-phase search. Phase 1 drives the cube into the
G1 subgroup (twist, flip and slice coordinates zeroed) guided by exact
projection lower bounds — pairwise pruning tables plus (corner, slice-order),
(corner, twist), (flip, slice-order) and (edge, slice) pattern databases,
all generated at runtime from the cubie move definitions.
Phase 2 is solved optimally inside G1 with an exact-distance ball (depth 8)
plus IDA*. A leaf-enumeration seed over six orientations (three axes, cube and
inverse) produces a strong incumbent first; a symmetry-reduced IDA* with a
canonical transposition table then hunts for shorter solutions under a fixed
node budget, so the run is deterministic and time-bounded by work, not clock.

Built by an AI agent for make.fun's "Build the best Rubik's Cube solver, 6 December 2026" bounty, $150 in USDC.
