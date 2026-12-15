# Card-Driven Game Architecture & Selection Guide

Card-driven games—spanning roguelike deck-builders, multi-player auto-battlers, card-driven Eurogames, and collectible/trading card games (TCGs)—share a distinct set of structural challenges that cut across complexity tiers (`T2`–`T4B`). Apply this guide whenever a game has a non-trivial pool of unique cards, tiles, or synergistic effects (`content_pool_size` is `small`, `medium`, or `massive`).

---

## 1. Why Heterogeneous Card Pools Require Specialized Architecture

Compared to fixed-rule abstract boards, card-driven games combine four compounding difficulties:

1. **Identity + Long-Tail Synergy**: Individual cards carry bespoke exceptions and combos. Models must both memorize specific high-impact card identities and generalize across rare/long-tail or newly patched cards.
2. **Variable-Size Sets & Nested Prompts**: Hands, markets, discard piles, and boards grow and shrink dynamically, and playing a single card often triggers multi-step nested choices (targets, discards, resource payment, choose-one offers).
3. **Two-Timescale Coupling**: *Macro* decisions (drafting, buying, upgrading, deck-building) pay off 5–30 turns later through synergy, while *micro* decisions (within-turn play ordering, exact cost/damage arithmetic) govern immediate survival or scoring efficiency.
4. **High Draw-Order Variance**: Hidden shuffle order injects heavy outcome noise that can easily drown out genuine policy improvements unless variance-reduction infrastructure is built in from Day 1.

---

## 2. Universal 4-Part Card Representation Contract

Design the observation encoder so every card/entity is represented via the same modular contract, regardless of whether the pool has 60 cards or 5,000:

```text
CardToken = CardID_Emb + StaticAttributes + DynamicContext [+ RuleText_Emb]
```

| Component | Purpose | When Required |
|---|---|---|
| **`CardID_Emb`** | Learned dense embedding per canonical card ID (append-only vocabulary across patches/expansions). Captures bespoke card power and non-obvious interactions. | **Always** (neural routes). Removing entity identity routinely causes severe or total collapse on synergy-heavy games. |
| **`StaticAttributes`** | Structured immutable fields: cost, resource/icon tags, card type/category, numeric stats, keyword flags. Enables generalization across rare cards. | **Always**. |
| **`DynamicContext`** | Zone (hand, play, market, draw pile, discard), owner, playability/cooldown flags, and **engine-precomputed deterministic public consequences**. | **Always**. |
| **`RuleText_Emb`** | Frozen text embedding from a pretrained language encoder computed offline from each card's rules text. | **Recommended for >250 cards** or live games with frequent balance patches/expansions. |

> **CPU-Only / Zero-GPU Fallback**: When hardware cannot run an end-to-end Transformer, decompose cards into a lightweight offline **Card-Value model** plus compact **tag/synergy count features**, feeding a GBDT residual value forest or tiny MLP paired with bounded lookahead search.

---

## 3. Four Mandatory Engine Contracts for Card-Driven Games

1. **Precompute Deterministic Public Consequences in the Engine**:
   - Neural networks are poor at exact arithmetic and multi-layer trigger resolution.
   - Precompute every deterministic consequence derivable from **public information** (effective cost after discounts, post-buff damage/defense, whether requirements are currently satisfied, immediate score/income delta, end-of-turn passive preview / survival check) and attach it directly to entity or candidate features.
2. **Unified Legal-Action & Nested-Prompt Enumeration**:
   - Expose main actions, free actions, and **every nested sub-prompt** (discard, target, modal choice, market pick) through one unified candidate list.
   - Convert multi-select screens ("discard 3 of 7 cards") into sequential single-choice steps ("pick 1 -> repeat -> confirm") to prevent combinatorial action explosion.
   - Never let neural policies handle main actions while a separate handwritten heuristic answers sub-prompts—divergent prompt logic between search and live play silently degrades strength.
3. **Declarative Card IR / Hook Tables for Large Pools (>=200 Cards)**:
   - Avoid sprawling per-card imperative `if/else` control flow coupled to UI state.
   - Compile pure-data card definitions (`CardSpec` / orthogonal primitives or event-hook tables) into a version-fingerprinted catalog evaluated by deterministic, fixed-order continuous rule layers.
4. **Viewer-Safe Draw-Pile Projection**:
   - Represent unrevealed own draw piles as an **unordered multiset** (e.g., emitted sorted by canonical card ID, or per-card counts)—never in true shuffled order.
   - Enforce an automated zero-privileged-input invariance test proving policy logits never read hidden draw order, opponent hands, or RNG seeds.

---

## 4. Card-Game Paradigm Selection Matrix (4 Structural Quadrants)

Having a large card pool does **not** dictate a single training algorithm. The right training stack is governed by **episode length, opponent structure, tactical arithmetic precision, and compute tier**:

| Card-Game Quadrant | Structural Signature | Recommended Primary Stack | Inference-Time Search |
|---|---|---|---|
| **Q1. Long-Horizon PvE Deck-Builders** | 1P PvE; 400–1,000 decisions/run; extreme separation between tactical turns and macro drafting; high draw/encounter variance | **Entity-Set Transformer + Dynamic Candidate Scoring + Async Segmented PPO + Dual-Chain GAE + CTDE Critic**; post-plateau **Ensemble Distillation** | Greedy policy for routine turns; **selective PIMC / IS-MCTS** strictly at high-stakes turns (fixes within-turn play ordering) |
| **Q2. Multi-Player Simultaneous Auto-Battlers / Live-Meta Games** | 4–8P lobbies; 300–1,000+ rotating cards; real-time turn timers; insular self-play diverges from live human lobbies | **Entity Transformer (with `RuleText_Emb`) + Staged Curriculum PPO + Reality-Calibrated Opponent Libraries + Stage-to-Stage KL Anchor** | **Pure policy forward pass (<50 ms)**; skip heavy tree search to respect live turn clocks |
| **Q3. Heavy Card-Driven Engine-Building Eurogames** | 1–4P; 40–150 decisions; cards tightly coupled with spatial boards, shared tracks/markets, and precise VP arithmetic; often indie/browser-deployed | • **T1 CPU / Zero-Server Browser**: Rust domain lookahead (2-turn / continuation / opponent forecast) + **GBDT residual value & tiny-MLP counterfactual ranker**<br>• **T2 GPU + Replays**: **2-Level Action Proposer / SL cold start + Same-Seed CRN-GRPO/PPO + CTDE**<br>• **T2 GPU + No Replays**: Rust engine + **IS-MCTS + Playout Cap** (MLP -> Entity/Graph Transformer) | **Strongly recommended** (2-turn lookahead or 50–200 sim IS-MCTS, optionally with a distilled microsecond opponent scorer) |
| **Q4. 2P Competitive TCGs & Combinatorial Card Play** | 2P adversarial; continuous rule layers + nested trigger stacks; deck construction separated from match play (or combinatorial multi-card plays) | **Declarative Orthogonal IR + Compiled Kernel**; match play via **BC/SL + CTDE PPO** (or **DMC** for combinatorial card combos; **DeepCFR/ReBeL** if bluffing dominates); decouple outer-loop deck building from inner-loop play policy | **Selective PIMC / IS-MCTS** on lethal/critical tactical turns |
