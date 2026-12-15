# Cross-Cutting Training Guide: Card-Driven Games

Use this guide alongside your selected archetype recipe whenever training an AI for a game with a substantial unique card/tile pool (deck-builders, card-driven Eurogames, multi-player auto-battlers, TCGs, or combinatorial card games).

---

## 1. Network & Action-Head Design: Entity-Set Transformer + Dynamic Candidate Scoring

Avoid fixed-dimension one-hot action masks over every possible `(card, target)` pair—they waste capacity on mostly-illegal logits and break whenever new cards are added.

### Standard Scalable Pattern
1. **Input Tokenization**:
   - Every visible entity (each card in hand, market/display card, active unit/building/tableau card, passive relic/tech, opponent summary, global state) becomes one token:
     `Token = Type_Emb + CardID_Emb + StaticAttrs + DynamicContext [+ RuleText_Emb]`.
   - Include **engine-precomputed deterministic public consequences** directly in entity/candidate features (effective costs, post-modifier damage/defense, requirement checks, immediate VP/income delta, end-of-turn survival preview).
2. **Backbone**:
   - Start M2 with a fast **compact MLP or 2-level proposer** while verifying rules, encoders, and throughput.
   - Once the pipeline is green and representation bottlenecks appear, upgrade to an **Entity-Set Transformer** (`d=128–256, 4–6L` on T2/T3; `d=384, 8L` on T4). Self-attention directly captures multi-card synergies across zones without hand-coding pairwise interaction tables.
3. **Dynamic Candidate Scorer**:
   - The engine enumerates the `M` legal candidates for the current decision (including nested prompts, with multi-select broken into sequential single-choice + confirm).
   - Each candidate binds to its referenced entity token(s) (e.g., `source_card_token`, `target_token`) plus candidate-specific delta preview features, and a shared scoring head outputs one scalar logit per candidate -> `softmax` forms the policy.
4. **Pruning Oversized Branching (`M > 50–100`)**:
   - Prepend a lightweight **2-level Hierarchical Action Proposer** (Level 1: action family; Level 2: option within family), keeping the Top-`K` candidates **plus at least one best candidate from every legal action family** (capping the active set to ~16–24 items without blinding the policy to rare strategic lines).

---

## 2. Three-Lever Variance Reduction Against Draw-Order Luck

Shuffle/draw randomness creates huge gradient variance in card games. Combine these three levers:

1. **Strict Viewer-Safe Policy Boundary + Automated Probe**:
   - Policy never sees true deck order (emit own draw pile sorted by card ID / counts), hidden opponent hands, or RNG seeds.
   - Assert `max_abs_diff(policy_logits_normal, policy_logits_zeroed_privileged) == 0.0` in CI and training sanity checks.
2. **Asymmetric Privileged Critic (CTDE)**:
   - Feed hidden draw-pile order, upcoming deck/encounters, or opponent hands **only** into a training-time `PrivCritic` (never exported to deployment, never read by test-time search).
   - Cuts advantage-estimation variance drastically in PPO/GRPO without compromising fair evaluation.
   - If your deployed agent uses MCTS/lookahead, train a separate **public-view value head** alongside the privileged critic.
3. **Common Random Numbers (CRN / Same-Seed Rollouts)**:
   - In RL training (especially heavy card Euros), roll out `K >= 2` trajectories from the **exact same initial setup & shuffle seed** and blend **within-seed group-relative advantage (GRPO-style, ~35%)** with **per-step GAE (~65%)**.
   - In evaluation, always use **paired duplicate deals** (swapping seats/models on identical card shuffles) so luck cancels out.

---

## 3. Solving Two-Timescale Credit Assignment (Drafting vs Tactical Play)

A drafted card or early engine piece rarely scores immediately—its payoff arrives 10–30 turns later after dozens of tactical card plays. Standard single-chain GAE decays credit too rapidly across tactical steps. Use one or more of these proven mechanisms:

- **Dual Advantage Chains (Long-Horizon Deck-Builders)**:
  - Compute per-step GAE on **tactical/combat steps** and a separate GAE chain directly across **macro/drafting/routing steps** (folding all intermediate rewards between two macro decisions into the earlier macro step).
  - Normalize the two advantage chains **independently** and give macro decisions a **higher entropy coefficient** (e.g., `0.05` vs `0.01` for tactical play) so the agent keeps exploring skips, upgrades, and niche synergies.
- **Segmented Trajectory Submission (Async Long-Run PPO)**:
  - Cut 400–1,000 step episodes into ~64-step segments at clean phase boundaries with value bootstrapping. Otherwise staleness filters silently drop early-game drafting steps while keeping only late-game steps.
- **Tempo-Residual & Future-Opportunity Auxiliary Targets (Engine-Building Euros)**:
  - Train auxiliary heads predicting **round-end VP gain (net of deterministic immediate VP)**, **remaining turn opportunities**, or **remaining-turns-adjusted residual score** (`target = anchor - tempo * remaining_turns - current_score`). These provide dense mid-horizon learning signals without distorting terminal win incentives.
- **Outer/Inner Loop Decoupling (Pre-Constructed Deck TCGs)**:
  - Separate **deck construction** (outer loop: evolutionary search, tournament meta balancing, or curated archetype pool) from **in-match play policy** (inner loop: trained across a diverse deck pool with deck-list/archetype conditioning).

---

## 4. Card-Pool Evolution, Patches & Output-Preserving Surgery

Card-driven games frequently receive balance changes, new expansions, or newly discovered engine features:
- Maintain an **append-only card vocabulary** (never renumber existing card IDs across versions).
- When adding new card features, candidate preview channels, or wider layers, use **output-preserving (zero-initialized) surgery** + a fresh optimizer so existing learned card knowledge transfers immediately.
- When patching game rules or card effects, run **stage-to-stage KL anchoring** (anchoring to the pre-patch checkpoint for the first ~50–100 iterations) to adapt smoothly without catastrophic forgetting.

---

## 5. Universal 6-Step Execution Playbook for Any New Card-Driven Game

1. **Lock Engine Fidelity & Unified Candidates (M0)**: Authoritative headless rules (or verified declarative IR), unified main + prompt enumeration, precomputed public consequences, zero-leakage unit test.
2. **Pick the Mainline by Compute × Horizon × Opponent Type (M1–M2)**:
   - *CPU-only / pure-browser*: Rust bounded lookahead + GBDT residual value & tiny-MLP counterfactual ranker.
   - *1 GPU + verified human replays*: Whole-game-split BC / 2-level proposer -> KL-anchored same-seed CRN-GRPO/PPO + CTDE.
   - *1 GPU + zero replays + short/mid horizon (<=150 steps)*: Rust fast engine + IS-MCTS + Playout Cap (MLP first -> Entity Transformer).
   - *Workstation/Multi-GPU + long horizon (400+ steps) or 8P meta*: Async Segmented PPO + Dual-Chain GAE / Reality-Calibrated Opponent Libraries + CTDE.
3. **Establish Powered Paired Duplicate-Deal Evaluation (M1)**: Never evaluate card games on 100–200 unpaired shuffles; size paired duplicate-seed benchmarks via `scripts/eval_power.py`.
4. **Diagnose Before Scaling (M3)**: Profile throughput first, inspect per-phase intake & macro entropy, and run the **Value-Headroom Diagnostic** before upgrading from MLP to Entity-Set Transformer.
5. **Break Post-Plateau Churn (M4)**: Use **same-architecture ensemble distillation** (smooth multi-checkpoint teacher on on-policy states) rather than distilling sparse noisy search re-picks.
6. **Add Targeted Inference-Time Lookahead Where Latency Allows (M4)**: Even strong greedy card policies make within-turn play-ordering mistakes (~70%+ of search re-picks in tactical card turns are ordering swaps). Adding selective PIMC / IS-MCTS at critical turns (or 2-turn lookahead + distilled `FastOppNet` in Euros) delivers reliable final-mile gains.
