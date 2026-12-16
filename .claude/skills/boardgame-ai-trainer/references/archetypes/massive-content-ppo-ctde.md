# Archetype: Massive-Content Card Games, Roguelike Deck-Builders & Auto-Battlers (T4B)

**Applies to**: Complex games with **hundreds to thousands of interacting cards/relics/units**, frequent balance patches, extreme episode horizons (400–1,000 decisions across tactical + macro phases), or large simultaneous lobbies (4–8 players) with strict real-time turn timers—such as 1P roguelike deck-builders, 2P competitive TCGs, and 8P auto-battlers.

---

## 1. Engine Architecture Is Half the Battle

Do not hand-code monolithic `if/else` spaghetti per card for 500+ cards:
- **If an authoritative compiled game binary exists** (e.g., commercial single-player deck-builder): Load the official rules assembly in a **presentation-stripped headless host** with binary IPC. Never trust a fast approximate rewrite unless it passes 100% parity on late-game expert states.
- **If building a simulator for a massive rotating card pool** (TCGs / auto-battlers):
  - Use a **Declarative Orthogonal Card IR** (pure-data card specs compiled to compact binary IR, or event-hook script tables over a shared effect context) + **fixed-order continuous rules evaluation layers** (e.g., suppression -> traits -> grants -> permissions/immunities -> modifiers -> triggers).
  - Store multi-step selections in a pure-data `continuations` stack so `GameState` is freely cloneable mid-prompt.
  - Expose a thin GIL-free Python binding (`PyO3` / `BatchEnv`) strictly decoupled from ML encoders and RL loops.
  - Maintain a **content-catalog vocabulary** (append-only across game patches) + automated scenario/live-replay regression gates.

---

## 2. Observation, Action & Model Architecture

### Entity-Set Transformer + Dynamic Candidate Scoring
Massive-content games have variable board sizes, changing hands, and hundreds of card identities where fixed flat action vectors break down:
1. **Entity Tokenization**: Represent every active entity (cards in hand/play/deck, creatures, relics, shop offers, pending choices, opponents, map nodes) as a typed record:
   - `Entity Token = Type_Emb + Card_ID_Emb + Optional_RuleText_Emb + Zone/Owner_Emb + Numeric_Features`
   - Including **rule-text embeddings** (from a frozen language encoder) improves zero-shot/patch transfer when new cards arrive.
   - **Precompute deterministic public consequences** in the engine (effective post-buff damage/block, end-of-turn passive resolution, per-candidate survival preview, route summaries). Ablations consistently show entity identity + precomputed public consequences are indispensable.
2. **Dynamic Candidate Scoring (No Fixed Action Output Layer)**:
   - Engine enumerates the `M` legal candidates (converting multi-select screens into sequential "pick one -> confirm" decisions).
   - Each candidate references up to 2 entity tokens (e.g., `card_A` targeting `enemy_B`) plus candidate features; a pointer/scorer head produces scalar logits over the `M` candidates -> `softmax` is the policy. (Alternatively, use a masked pointer head when total slots are fixed and bounded, e.g., ~250 slots in an auto-battler).
3. **Model Scale**:
   - **T3 Workstation GPU**: `d=256, 6L` (~5M–20M params including vocab embeddings).
   - **T4 Multi-GPU Cluster**: `d=384, 8L, 8H` (~18M–40M+ params).
4. **Asymmetric Critic (CTDE)**:
   - Feed hidden draw-pile order, upcoming encounters, or opponent hidden boards **strictly to the training value head**—never to the policy. Enforce with a per-batch zero-privileged-input probe test.

---

## 3. Core Training Recipe: Async Segmented PPO

Deep MCTS inside every step of an 800-step run or 8P real-time lobby kills throughput. Use **high-throughput Async PPO** as the training backbone:

### A. Multi-Timescale Credit Assignment (Roguelike / Two-Phase Games)
- Split advantage computation into **two separate GAE chains** normalized independently:
  1. **Tactical / Combat Chain**: standard per-step GAE (`gamma=1.0, lambda=0.95`).
  2. **Macro / Out-of-Combat Chain** (map routing, card drafting, shops, upgrades): compute GAE directly **across macro decisions only**, folding all intermediate tactical rewards between two macro choices into the earlier macro step! Without this, 40 combat steps decay a card-draft choice's credit to near-zero.
- Set **per-decision-type entropy coefficients** (e.g., `0.01` for tactical combat, `0.05` for macro picks) so macro choices don't prematurely collapse into greedy habits.

### B. Segmented Submission & Staleness Control (Critical for Long Runs)
- Never wait until an 800-step run finishes before shipping trajectories in async PPO—staleness filters silently drop the beginning of every run (Act 1 / early turns vanish from training!).
- Cut trajectories into **segments** (e.g., every ~64 steps, cleanly at phase boundaries) with value bootstrapping from the next segment's start state.
- Use bounded **backpressure queues** (e.g., 0.75–1.5 batches capacity) and monitor **per-phase sample intake rate**, not just global drop rate.

### C. Opponent Modeling & Curricula
- **Single-Player PvE (Deck-Builders)**: Mix full runs with **real-run snapshot curricula** (replaying hard mid/late encounters from real agent trajectories) sharing one network via a mode embedding. Avoid artificial forced random macro picks during data collection (they inject massive outcome noise into TD targets).
- **8-Player Meta / Auto-Battlers (Reality-Calibrated Opponent Libraries)**:
  - Pure self-play in 8-player stochastic games can converge to an insular lobby meta that underperforms on live ladders.
  - Populate the 7 opponent seats from **graded opponent libraries** built from top-human statistics & recalibrated turn-by-turn to real live-game opponents (keep exam libraries strictly held out from training!).
  - Progress through staged curricula (simplified rules -> full content -> player-only view -> win/first-place utility -> graded calibrated libraries), anchoring each stage to the previous stage with a **KL penalty** for the first ~100 iterations.

### D. Numerical Stability & Optimizer
- Learner: `bf16` autocast + `TF32`, fused Adam, `clip=0.2`, `target_kl=0.02–0.05`, gradient clip `1.0–2.0`, and a **non-finite gradient guard** (skip batch on NaN/Inf). Actors infer in `fp32`.

---

## 4. Post-Plateau Gains: Ensemble Distillation & Selective Test-Time Search

1. **Same-Architecture Ensemble Distillation**: When main-line PPO enters a churn plateau (even after lowering LR), average 4–8 strong late checkpoints on the student's own rollout states and distill into one smooth network—reliably adds +2 to +4+ pp win-rate.
2. **Selective Decision-Time Search**:
   - Run pure greedy forward passes during routine turns (fast enough for <50 ms live turn timers).
   - For high-stakes turns where time permits (e.g., final bosses, elite fights, lethal puzzles), invoke **PIMC rollout search** or **Information-Set Tree Search** guided by the trained policy + public value head (typically lifting win-rate another +3 to +6 pp, primarily by fixing within-turn play ordering).
   - **Never** let live search read the true RNG seed, and do not expect naive distillation of sparse search re-picks to outperform smooth ensemble distillation.
