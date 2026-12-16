# Archetype: Light & Mid-Weight Modern Eurogames Fast Track (T2A & T2B)

**Applies to**: Clean-rule modern tabletop games with 2–4 players, short-to-medium horizons (20–80 turns), moderate action spaces (20–200 legal moves), and localized randomness (bag draws, tile flips, market refills, dice)—such as tile-drafting games (e.g., Azul), gem/card engine builders (e.g., Splendor), spatial tile-laying games (e.g., Cascadia), route-building games (e.g., Ticket to Ride), and dice-resource trading games (e.g., Catan).

> **Core philosophy**: Do not over-engineer T2 games with T4 infrastructure. A crisp Rust/C++ engine (<1,500 LOC) unlocks superhuman or top-club play in **hours to 2 days** on consumer hardware.

---

## 1. Choosing Between the Three Fast-Track Recipes

| Recipe | Compute Needed | Best Fit Within T2 | Expected Time to Strong Bot |
|---|---|---|---|
| **Track 1: Search + CMA-ES Heuristic Tuning** | **T1 CPU-only** | Low-hidden-info tactical/drafting Euros (e.g., Azul, Splendor, Cascadia) | **2–8 hours** |
| **Track 2: Compact AlphaZero / Gumbel AZ** | **T2 Single Consumer GPU** | Public-board / low-stochasticity Euros (T2A) aiming for domain-free superhuman play | **6–48 hours** |
| **Track 3: Maskable PPO (Vectorized Env)** | **T2 Single Consumer GPU** | High-stochasticity, hidden-goal, or 3–4P blocking/dice Euros (T2B: route/dice games) | **12–72 hours** |

---

## 2. Track 1: Expectimax / Determinized MCTS + CMA-ES (Zero GPU)

1. **Fast Compiled Engine**: Implement the game in Rust/C++ with zero heap allocation in the step loop (target >10,000 games/sec random playout or >50,000 states/sec).
2. **Compact Heuristic Evaluation (10–30 interpretable features)**:
   - Immediate score + end-game bonus progress (row/column/set completion potential).
   - Engine efficiency (cost discounts, income rate, action economy, flexibility).
   - Penalty/risk terms (overflow/floor penalties, blocked slots, tempo remaining until endgame trigger).
3. **Search Backbone**:
   - **Within-round deterministic phase** (e.g., tile-drafting after factories are revealed): run **Alpha-Beta / Expectimax** to round end! Often the entire remaining round fits cleanly in a shallow exact search.
   - **Across-round stochastic transitions** (bag draws / card reveals): use **Expectimax** (sampling K=4–16 representative draws) or **Determinized MCTS** with a chance-node branching cap.
4. **Automated Weight Optimization (CMA-ES)**:
   - Parameterize your 10–30 heuristic weights as a real vector `theta`.
   - Optimize `theta` via **CMA-ES** (or evolutionary tournament) using paired duplicate-deal matches against a rotating hall-of-fame pool of past elites.

---

## 3. Track 2: Compact AlphaZero / Gumbel AlphaZero (1 Consumer GPU)

1. **Observation & Action Encoding**:
   - Use a compact flat vector + structured spatial/slot channels (typically 100–600 floats).
   - Fixed discrete action space with an exact boolean legal mask (typically 30–200 actions).
2. **Network Size**: Keep it nimble—**residual MLP (`256×3` or `384×4`, ~0.3M–1M params)** or small 2D CNN if the board is grid-based.
3. **Handling Chance Nodes Cleanly**:
   - Option A (**Determinization / IS-MCTS**): Resample hidden bag/deck draws per simulation or run root-level determinization.
   - Option B (**Branch-Capped Chance Nodes**): Explicitly represent random card reveals/draws as chance nodes in the MCTS tree but cap sampled outcomes per chance node (`k = 2–4`) to prevent tree explosion.
4. **KataGo Accelerators to Include from Day 1**:
   - **Playout Cap Randomization**: 25% full search (100–200 sims) for policy+value, 75% fast search (25–40 sims) for value-only.
   - **Auxiliary Score-Margin Head**: Predict `score_diff / scale` alongside multi-seat win-share.
   - **Gumbel Root Option**: For 2P T2A games, Gumbel Sequential Halving works very well at just 16–32 sims/move.

---

## 4. Track 3: Maskable PPO (High-Stochasticity / Multiplayer T2B)

When dice rolls, hidden objective cards, or 3–4P trading make deep tree search noisy:
1. **Vectorized Batched Environment**: Run 64–512 concurrent games in a GIL-free Rust/PyO3 `BatchEnv` with exact action masks (`-1e9` applied to illegal logits before softmax).
2. **Multi-Seat Self-Play Pool**:
   - Play 70–80% against the latest policy and 20–30% against sampled historical checkpoints to prevent rock-paper-scissors cycling.
3. **Reward Design**:
   - Primary: Terminal win-share (e.g., `1st = +1`, `4th = -1`, or rank-normalized) + small calibrated final-score margin (`0.05–0.15 × normalized_VP`).
   - Avoid dense hand-crafted per-turn shaping once the agent learns legal scoring—it biases tempo decisions.
4. **Hyperparameter Starting Point**:
   - `gamma = 0.995–1.0`, `gae_lambda = 0.95`, `clip = 0.2`, `entropy_coef = 0.01`, `epochs = 2–4`, `target_kl = 0.02–0.03`.
   - Optional **CTDE Critic** (feeds hidden opponent goals/hands to value head only during training) lowers gradient variance for free.
