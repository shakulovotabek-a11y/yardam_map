# Archetype: Classic Perfect-Information Search & NNUE (T0 – Tactical T1)

**Applies to**: 2-player, zero-sum, deterministic, perfect-information games with sharp tactical lines or small-to-medium branching factors (e.g., Tic-Tac-Toe, Connect Four, Checkers, Othello, Chess, Xiangqi, Shogi).

---

## 1. Decision Split: Pure Alpha-Beta vs NNUE vs Lightweight AlphaZero

| Sub-Type | Recommended Recipe | Why |
|---|---|---|
| **T0 Tiny/Small State Space** (Tic-Tac-Toe, Connect Four, Checkers, Othello) | **Bitboard + Iterative-Deepening Alpha-Beta + Transposition Table + Compact Heuristic** (or exact endgame solver) | Evaluates 1M–50M nodes/sec on CPU; reaches superhuman or solved strength with zero GPU training. |
| **T1 Sharp Tactical Games** (Chess, Xiangqi, Shogi) | **Alpha-Beta + NNUE** (Efficiently Updatable Neural Network) | Deep tactical sequences (10–25+ plies) require ultra-fast leaf evaluation (`O(1)` incremental accumulator updates per move) that deep CNNs cannot match on CPU. |
| **Domain-Free Baseline / Education** (Othello, Connect Four, small Chess variants) | **Lightweight AlphaZero** (`small ResNet/CNN + PUCT MCTS`) | Requires zero handcrafted evaluation features; trains to superhuman level on T0 games in 1–4 hours on a single consumer GPU. |

---

## 2. Core Engineering Recipe: Alpha-Beta + NNUE

### Engine Representation
- Represent the board using **64-bit / 128-bit bitboards** (or compact incremental arrays) with **make/unmake move** rather than deep state cloning.
- Maintain a **Zobrist hash** updated incrementally in `O(1)` per move for transposition table lookups.

### Search Stack (Add Incrementally, Testing Each via SPRT)
1. **Negamax + Alpha-Beta Pruning** + **Iterative Deepening** (enables strict wall-clock budgeting and move ordering).
2. **Transposition Table (TT)**: Store best move, depth, score, and bound type (`EXACT`, `LOWER`, `UPPER`).
3. **Move Ordering** (biggest pruning multiplier): TT move -> winning captures (MVV-LVA / SEE) -> killer moves -> history heuristic.
4. **Quiescence Search**: Search tactical captures/checks at horizon nodes to eliminate the horizon effect.
5. **Safe Pruning & Reductions**: Null-Move Pruning (watch for zugzwang), Late Move Reductions (LMR), Futility / Aspiration Windows.

### NNUE Training Pipeline
1. **Sparse Feature Set**: Encode relative piece-square interactions (e.g., King-bucketed Piece-Square features or board-symmetric sparse binary indices) so moving one piece flips only 2–4 input bits.
2. **Architecture**: Sparse input -> wide incrementally-updated accumulator (`256–1024` int16) with clipped ReLU (`SCReLU`) -> 2 tiny dense hidden layers (`32 -> 32 -> 1`), quantized to `int8/int16` for CPU SIMD (AVX2 / NEON / WASM SIMD).
3. **Data Generation**: Generate quiet (non-tactical) positions via self-play using an initial heuristic Alpha-Beta engine (or shallow random openings + search); label each position with a blend of **search score** (`lambda * sigmoid(eval)`) and **game outcome** (`(1 - lambda) * WDL`).
4. **Iterative Bootstrapping**: Replace heuristic eval with NNUE v1 -> generate cleaner higher-depth self-play data -> train NNUE v2 (2–4 generations yield massive Elo jumps).

---

## 3. Common Pitfalls & Guardrails
- **Never skip quiescence search** in tactical capture games—static leaf evaluation right before a recapture ruins search accuracy.
- **Filter tactical/in-check positions** when training NNUE evaluation heads; train primarily on quiet positions where static evaluation is meaningful.
- **Evaluate via SPRT** (`scripts/eval_power.py sprt`) with diverse opening books (fixed 2-game paired color swaps per opening) so every pruning tweak is proven to add real Elo.
