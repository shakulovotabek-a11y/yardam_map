# Plateau Breaking, Distillation & Production Deployment

Once M3 training matures, the final 10–20% of practical competitiveness and product usability comes from **distillation, targeted inference-time compute, and zero-drift lightweight deployment**.

---

## 1. Breaking Post-Plateau Churn via Ensemble Distillation

In late-stage RL (PPO or self-play), training often hits a noisy equilibrium where the agent wins/loses coin-flip games inconsistently across snapshots—and simply decaying the learning rate barely reduces policy churn.

**Proven Recipe (Same-Architecture Ensemble Distillation)**:
1. Collect 4–8 strong, diverse late-stage checkpoints (from different update steps or seeds with the **same architecture**).
2. Generate target state distributions by rolling out the **student's current policy** (on-policy state visitation avoids covariate shift).
3. Compute the **smooth ensemble average** of teacher policy logits/probabilities and value predictions on those states.
4. Train a single student network (initialized from a strong checkpoint) with KL divergence to the ensemble policy + MSE/HL-Gauss to the ensemble value.
5. **Why it beats search-label distillation**: Ensemble teachers produce dense, smooth, low-variance probability targets across every legal move, whereas sparse search re-picks carry high noise and tiny Q-value margins that networks struggle to absorb.

---

## 2. Targeted Test-Time Search (Compute Only Where It Matters)

Running deep search at every decision of a 400–800 step game is prohibitively slow for real-time play, yet pure greedy policies make avoidable within-turn ordering and endgame blunders.

- **Critical-Turn Gating**: Invoke test-time search (PIMC rollouts, IS-MCTS, or bounded beam search) strictly on high-leverage phases—e.g., endgame scoring turns, boss/elite encounters, or era transitions—while running fast greedy forward passes elsewhere.
- **Note on Confidence Gating**: Greedy top-1 probability is often a weak predictor of whether search will change the move; gating by **game phase / turn leverage** is generally more reliable than gating by policy confidence alone.
- **Distilled Microsecond Opponent Model (`FastOppNet`) for Multi-Player Search**:
  - Standard MCTS in 3–4P games often assumes static/passive opponents or spends 75% of its compute running the heavy main network on opponent turns.
  - **High-ROI Solution**: Distill a tiny, microsecond-latency opponent scorer from your main policy (reusing compact root + candidate features) and invoke it for opponent nodes inside PUCT/lookahead search. This eliminates passive-opponent blind spots (such as feeding shared resources to rivals) at <10% latency cost.

---

## 3. Zero-Server & Low-Latency Deployment Patterns

| Target Environment | Recommended Runtime & Model Format | Numerical Parity Standard | Typical Move Latency |
|---|---|---|---|
| **Browser / Web App (Zero Inference Server)** | **Rust Engine + Model compiled to WebAssembly (WASM SIMD)** running inside a **Web Worker** (weights embedded or fetched as gzipped binary/JSON) | Golden fixture check against PyTorch / NumPy (`max abs diff < 1e-5` to `1e-6`) | 5–600 ms (greedy ~5–30 ms; 100-sim MCTS ~200–600 ms) |
| **Ultra-Light Browser / Mobile** | Pure Rust/TS lookahead + **JSON-exported GBDT trees or tiny 1-hidden-layer MLP** | Embedded 3-sample `verification` block inside every model JSON verified on load | 10–300 ms on CPU, zero server cost |
| **Desktop / Native Local Engine** | Native Rust/C++ + **int16 quantized NNUE** or **ONNX Runtime / libtorch / candle** | Bit-exact legal move check + float tolerance fixture | <1 ms (NNUE) to 50 ms |
| **Live Ranked / Online Game Server** | Dedicated worker pool with **explicit CPU/memory quotas**, per-move hard wall-clock budget, safe timeout fallback to fast greedy policy, and strict version handshake | Continuous canary telemetry + live illegal-move/timeout counters | 30–2,000 ms (depends on real-time vs turn-based SLA) |

### Production Deployment Checklist
- [ ] Strip all training-only modules (`PrivCritic`, replay buffers, debug RNG access) from exported inference bundles.
- [ ] Embed a **model + rules + feature-schema SHA-256 manifest** in every release artifact; fail fast if frontend/server/model versions drift.
- [ ] Benchmark **P50 and P95 latency** on realistic production hardware (e.g., 2 vCPU shared server or mid-range browser laptop), not just a fast dev workstation.
- [ ] Maintain a **safe deterministic fallback** (fast greedy forward pass or tactical heuristic) if search exceeds its wall-clock deadline.
- [ ] Keep legacy save/replay format compatibility whenever upgrading bundled WASM/native AI binaries.
