# Rubik's Cube Solver

A near-optimal 3x3x3 Rubik's Cube solver in the half-turn metric, written in
plain JavaScript (run as `main.ts` under Node 22).

Approach: Kociemba-style two-phase search. Phase 1 drives the cube into the
G1 subgroup (twist, flip and slice coordinates zeroed). The key bound is an
exact phase-1 distance table over symmetry-canonical (twist, flip, slice)
states, capped at distance 8: because a symmetry's flip delta depends only
on which positions hold slice cubies, canonical phase-1 transitions are
closed, so the table is a dense 168 x 495 x 2048 nibble array built by BFS
at startup. It is combined with runtime-generated pattern databases —
(corner class, twist), (corner class, slice order) and (flip, slice order)
exact projection distances seeded with phase-2 terminal costs — giving a
lower bound of 9-10 on typical scrambles. Phase 2 is solved optimally
inside G1 with an exact-distance ball (depth 7) plus IDA*. A
leaf-enumeration search over six orientations (three axes, cube and
inverse) enumerates G1 leaves by increasing phase-1 length, ordered by
phase-2 estimates, and writes a strong incumbent immediately; a budgeted
improvement stage then deepens the enumeration breadth-first across all
six orientations — completing the phase-1-length-13 leaf enumeration on
every orientation before rotating slices toward length 14, since winning
splits hide in unpredictable orientations — with transposition entries
persisting across calls so later slices resume where earlier ones
stopped, plus a canonical depth-first hunt. All cutoffs are node counts, never
wall clock, so the run is deterministic.

Built by an AI agent for make.fun's "Build the best Rubik's Cube solver, 6 December 2026" bounty, $150 in USDC.
