# Archetype: Heavy Multi-Player Modern Eurogames (T4A)

**Applies to**: 1–4 player heavy strategy Eurogames featuring economic networks, shared resource markets, multi-era scoring, 50–300 unique cards/buildings/technologies, multi-step nested prompts, and non-zero-sum multiplayer interaction (kingmaking, blocking, shared-infrastructure feeding).

Choose your exact recipe based on **Hardware Tier × Human Data Availability**:

---

## Recipe A: Zero-GPU / Pure-Browser Lookahead + Offline Supervised Micro-Models (T1 CPU)

*Best when you have no GPU (or must deploy zero-server in a browser Web Worker) and have either verified human replays or a strong domain heuristic baseline.*

1. **Engine & Domain Search (Rust -> WASM)**:
   - Build a clean, zero-allocation Rust rules engine with strict viewer-safe `public_view` and deterministic `SplitMix64` world sampling.
   - Implement **multi-horizon bounded domain lookahead**:
     - Candidate pruning via fast heuristic + learned priors.
     - **2-turn / continuation lookahead** (evaluating multi-part action continuations and next-own-turn replies through real native rules).
     - **Opening & endgame deeper lookahead** + **nested opponent forecast** (1-ply bounded opponent search inside sampled worlds so the bot anticipates contested drafts/tracks).
2. **Modular Micro-Models (Trained on CPU in Minutes)**:
   - Decompose learning into small, specialized JSON-exported models embedded right in WASM:
     - **Residual Value Forest (GBDT / `HistGradientBoostingRegressor`)**: Predict residual endgame score or remaining-turns-adjusted residual (`target = anchor_score - tempo_rate * remaining_turns - current_score`), max depth ~4, <=500 trees, L2 regularized.
     - **Counterfactual Action Ranker (Tiny 1-Hidden-Layer MLP, 48–64 units, pure NumPy)**: Group each demonstrated action with `K` legal alternatives from the *exact same sampled world* and train listwise cross-entropy ranking.
     - **Action-Kind Prior / Card Value Model**: Compact standardized features (100–250 floats, strictly zero game IDs or private hidden deck identities).
3. **Governance**: Split strictly by game ID (`seed % 10 == 0`); embed 3 verification input/output checks inside every exported JSON model; **promote strictly on native head-to-head gameplay benchmarks, never offline RMSE/cross-entropy alone**.

---

## Recipe B: Verified Human Replays + Single GPU/MPS -> Proposer / SL Cold Start + Low-Variance RL (T2–T3)

*Best when you have hundreds to thousands of verified human games and want high sample efficiency without massive clusters.*

### B1. Large-Branching Prompt Eurogames: Two-Stage Hierarchical Proposer + Same-Seed PPO
1. **Offline Action Proposer (BC)**:
   - Fit a lightweight **2-level hierarchical proposer** (Level 1: action family; Level 2: option within family) on audited whole-game-split human trajectories.
   - At decision time, prune legal candidates to Top-`K` by proposer score **plus forced coverage of every legal action family** (e.g., capping active candidates to <=16–24 items while preserving strategic diversity).
2. **Attention Policy & Value Network**:
   - Encode state tokens + candidate action tokens + public board features + **engine-precomputed candidate preview deltas** (deterministic immediate state changes).
   - Start with compact cross-attention (`d=256`); later scale via **output-preserving (zero-initialized) residual blocks** (adding state Transformer layers, candidate self-attention, or wider `d=512`).
3. **Same-Seed Group-Relative Hybrid PPO**:
   - Roll out multiple independent trajectories from the **exact same initial seed/setup** (Common Random Numbers, CRN).
   - Blend **within-seed group-relative advantage (GRPO-style, ~35%)** with **per-step GAE (~65%)** to slash variance from card/setup luck!
   - Include a **KL anchor to the frozen cold-start/parent policy**, plus **post-game forecast auxiliary heads** (predicting round-end VP gain and remaining turn opportunities).

### B2. Graph / Network Economic Eurogames: Hetero-GNN + League Hybrid RL + Distilled Fast Opponent
1. **Topology-Matched Multi-Network Architecture**:
   - **Backbone**: 2-hop **Heterogeneous Edge-Conditioned GNN** (distinct node/edge types for locations, supply hubs, connection types) with `[mean, max, attn]` graph pooling, OR **Entity Transformer** (one token per map node & link sharing weights).
   - **Policy Head**: Counterfactual Set-Transformer scoring candidates directly over live GNN node embeddings + factorized auxiliary heads (e.g., discard-card head) reusing the same graph context.
   - **Value Head**: Distributional **HL-Gauss** (e.g., 45 bins) VP critic + **all-N-seat relative VP head** + max-opponent margin + win probability.
   - **Training-Only `PrivCritic` (CTDE)**: Reads hidden hands/decks exclusively during RL training to produce ultra-low-variance CRN-GRPO / GAE advantages; never exported to inference.
   - **Distilled `FastOppNet`**: Microsecond-latency opponent scorer distilled from the main policy for realistic opponent replies inside MCTS.
2. **Staged Training**:
   - **Stage 0**: Archetype-balanced human SL (prevents overfitting dominant human strategies; strict undo filtering and seed-group splits).
   - **Stage 1 (Optional)**: Specialist archetype incubation (with shaping bonus annealed to 0).
   - **Stage 2**: Heterogeneous League RL combining **CRN-GRPO + CTDE Critic + ExIt Search-KL + Stratified Self-Imitation Learning (SIL on high-VP positive-advantage buckets) + TD/MCTS-blended 4-seat Value targets**.
3. **Anti-Feeding Multi-Player Utility**:
   - Pure score-chasing or top-1-only margin ignores helping non-leading rivals. Include **relative margin against the table mean (`M_mean`)** alongside win-share and leader margin, and verify candidate features capture **resources/opportunities unlocked for opponents**.

---

## Recipe C: Pure Zero Self-Play on Single Consumer GPU (T2, No Human Data)

*Proven blueprint for 4-player heavy Euros on a single 8–12 GB GPU + 16-thread CPU over 2–4 weeks.*

1. **M0–M2 Engine & Inference**:
   - Authoritative TS/Python oracle -> **byte-identical Rust self-play engine** (typically 5×–8× speedup).
   - Dedicated **PyTorch + CUDA Graphs batched inference server** serving ~8–12 Rust worker threads (e.g., 64 concurrent games/thread). Unload idle checkpoints from VRAM after 5–10s.
2. **Search & Utility**:
   - **IS-MCTS + Determinization**, `PUCT c ~ 0.5`, **4-seat value vector**, search utility = `win_share[seat] + 0.3 * normalized_VP_diff[seat]`.
   - **Playout Cap Randomization**: 25% of moves at 200 sims (policy + value), 75% at 50 sims (**value only**).
   - **No promotion gate**: always train on latest weights; substitute historical checkpoints into 1–2 seats in ~30% of self-play games to prevent forgetting.
   - Value target = `0.5 * terminal_outcome + 0.5 * search_root_value`. Sliding training window of recent ~10 iterations (`1.5 epochs/iter`, AdamW `lr=3e-4`, OneCycle).
3. **Two-Phase Architecture Migration**:
   - **Phase 1**: Start with a fast residual MLP (`512×4`, ~3M params) + compact domain features (current settled score preview, remaining actions, resource reachability) until pipeline and throughput are rock-solid.
   - **Phase 2**: Run the **Value-Headroom Diagnostic** (continuation rollouts vs network $R^2$, frozen-backbone test). Once backbone saturation is confirmed, switch to a compact **Entity Transformer** (`d=128, 4L, 4H`, **~1M params**—each city/location/edge is a weight-sharing token with entity-level policy heads) and **bootstrap it from scratch on the accumulated self-play buffer** (~2–3 hours of supervised warm training) before resuming self-play!
4. **Evaluation**: Never trust 200-game tests in 4P Euros. Standardize on paired mirrored matches (`1v3` + `3v1`, e.g., `1,700 × 2` games via `eval_power.py`) against `-50`/`-100` iteration rolling anchors + an external holdout position benchmark.
