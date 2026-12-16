# Statistical Evaluation & Plateau Diagnostics

Rigorous evaluation and systematic root-cause diagnosis separate projects that steadily climb in strength from projects that chase phantom gains for weeks.

---

## 1. Statistically Powered Evaluation Protocol

### Why Small Samples Lie
- In a **2-player** game, single-game outcome std is ~0.50; detecting a +5 pp win-rate gain (55% vs 50%) at 80% power requires ~**780 unpaired games** (reduced substantially by paired duplicate deals).
- In a **4-player** 1v3 match, single-game win-share std is ~0.44; distinguishing +/-0.03 win-share reliably requires ~**1,700 paired games per direction** (3,400 total). A 200-game test can only detect massive +/-0.07+ swings—calling a 200-game tie "no effect" is a statistical fallacy.

### Mandatory Evaluation Rules
1. **Compute sample size first** using `scripts/eval_power.py sample-size`.
2. **Use Paired, Seat-Rotated Matches**:
   - Play identical RNG seeds / deals across symmetric seat assignments (e.g., 2P: Candidate plays Seat 0 then Seat 1 on the same seed; 4P: Candidate plays 1 seat vs 3 baselines across all 4 seat rotations, or 1v3 + 3v1 mirrored pairs).
   - Pairing cancels deal/setup luck and shrinks variance dramatically.
3. **Strict Three-State Verdict**:
   - Report every test strictly as **`BETTER`**, **`WORSE`**, or **`INCONCLUSIVE`** (never say "no effect" when the confidence interval still spans meaningful gains).
4. **Track Score Margin as a Lower-Variance Secondary Metric**:
   - In VP-based games, score difference (VP margin) typically has much lower relative variance than binary win/loss and catches regressions earlier.
5. **Prevent Anchor Saturation & Peeking Bias**:
   - Once your agent beats a fixed anchor >80–90% of the time, the anchor is saturated and blind to further gains. Switch to **rolling historical anchors** (e.g., `-50` or `-100` iterations ago) plus periodic tournament pools.
   - Never stop an evaluation early the moment `p < 0.05` (sequential peeking inflates false positives); if you want early stopping, use **SPRT** (`scripts/eval_power.py sprt`) with pre-registered bounds.
6. **External Generalization Check**:
   - Maintain a held-out set of positions from real human play or independent external bots. Self-play agents often stay overconfident on out-of-distribution board states humans reach; monitoring value calibration on external positions catches blind spots early.

---

## 2. Systematic Plateau Diagnostic Tree

When playing strength stops improving, **do not guess a random algorithm trick**. Run these five diagnostics in exact order:

```text
Strength Stalled?
  ├─ 1. THROUGHPUT CHECK: Are we simply starved of iterations/wall-clock?
  │     ├─ Measure GPU utilization %, decisions/sec, games/min, OS throttling, VRAM leaks.
  │     └─ If GPU util < 50%: optimize simulation/encoding/IPC first (not the neural net).
  │
  ├─ 2. DATA INTAKE & STALENESS CHECK: Is every game phase actually reaching the learner?
  │     ├─ Log per-phase/per-act intake rate (early game vs midgame vs endgame), not just total drop rate.
  │     ├─ Check value-head train vs val loss (value memorization -> add Playout Cap value-only samples).
  │     └─ Check exploration noise: forced random actions in macro decisions inject huge outcome variance.
  │
  ├─ 3. HEALTH & PLASTICITY CHECK (cheap local telemetry):
  │     ├─ Check gradient norms, weight-displacement ratios, dormant units, policy entropy by decision type.
  │     ├─ Check if entropy collapsed on rare macro decisions (give macro decisions a higher entropy coef).
  │     └─ Check if a validation rollback gate is silently rejecting every update on a tiny validation split.
  │
  ├─ 4. VALUE-HEADROOM & REPRESENTATION DIAGNOSTIC (proves if architecture is saturated):
  │     ├─ Sample 1,000-2,000 representative states.
  │     ├─ Estimate "true" value via 16-32 continuation rollouts per state (or deep search root value).
  │     ├─ Compare Network Value R^2 vs Search/Rollout R^2:
  │     │    • Large gap (e.g., Network R^2 = 0.75 vs Search R^2 = 0.84) => Value head has major headroom.
  │     ├─ Freeze the backbone and retrain ONLY the value head (or double data/value-loss weight):
  │     │    • If head-only retraining & more data fail to close the R^2 gap => BACKBONE REPRESENTATION IS SATURATED!
  │     │    • Action: Upgrade architecture (e.g., MLP -> Entity Transformer / GNN / Global Pooling)
  │     │      or add missing domain-computed public features (e.g., exact reachability/combat preview).
  │
  └─ 5. CHURN & OPPONENT-DISTRIBUTION CHECK (post-convergence plateau):
        ├─ Measure policy flip-rate across adjacent checkpoints on fixed states; if ~25-35% of close games
        │  oscillate due to RL churn (even after halving LR) -> apply Same-Architecture Ensemble Distillation.
        ├─ Inspect loss replays: are losses concentrated in specific tactical endgames? -> add selective
        │  test-time search (PIMC / IS-MCTS) at those critical states.
        └─ Losing to external humans/bots despite beating self-play? -> opponent-distribution mismatch:
           introduce Reality-Calibrated Opponent Libraries or mix diverse historical/archetype opponents.
```

---

## 3. Common "Clever Tricks" That Frequently Disappoint (Ablate Carefully)

Before investing weeks into complex add-ons, note that empirical board-game ablations frequently show **neutral or negative wall-clock ROI** for:
- **Strict AlphaZero Promotion Gating** in noisy multiplayer games (burns 30–40% of wall-clock trying to pick a winner amid high variance; training directly on latest weights + periodic evaluation is faster and smoother).
- **Heavy PFSP / Exploiter / Style-Shaped Leagues** when the game already has rich setup randomness and high seat variance (often slows iterations by 40–50% without exposing real weaknesses).
- **Naive Gumbel Min-Max Normalization** in 3–4P non-zero-sum games (can produce overly sharp targets compared to standard PUCT visit distributions).
- **Distilling Sparse/Noisy Search Labels** directly into a policy network (small noisy Q-gaps fail to transfer cleanly; distilling a smooth same-architecture checkpoint ensemble transfers far better).
- **Widening an Already-Saturated Flat MLP** (e.g., 512 -> 1024) instead of switching to a topology-aligned Entity Transformer / GNN.
- **Letting the Policy Choose Equivalent Low-Level Sub-Options** (e.g., picking which identical resource supply node to spend from) inside the main action prior—better resolved post-search via value evaluation or deterministic canonicalization.
