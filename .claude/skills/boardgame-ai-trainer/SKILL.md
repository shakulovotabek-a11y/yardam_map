---
name: boardgame-ai-trainer
description: >-
  Guide end-to-end training execution for board game and tabletop AI systems: select the
  concrete algorithm recipe (Alpha-Beta/NNUE, KataGo, AlphaZero/Gumbel, CMA-ES, GBDT+Search,
  CFR/DeepCFR/ReBeL, DMC, or PPO/CRN-GRPO/CTDE), generate a gated M0-M4 training roadmap,
  design statistically powered paired evaluations, diagnose plateaus and throughput bottlenecks,
  and plan distillation and lightweight deployment. Use this skill after scoping infrastructure
  (or with an existing ai-blueprint.json), when writing a training loop, evaluating checkpoints,
  or troubleshooting a stalled or overfitting board game AI.
---

# Board Game AI Trainer

Execute a disciplined, evidence-driven training lifecycle—from parity-verified baseline (`M0`) to statistically validated competitive deployment (`M4`).

Respond in the user's language while preserving canonical technical terms (`KataGo`, `Playout Cap`, `IS-MCTS`, `PUCT`, `PPO`, `CRN-GRPO`, `GAE`, `CTDE`, `NNUE`, `CFR`, `SPRT`, `WASM SIMD`).

## Workflow

### Step 1: Load or Reconstruct the Architecture Blueprint

1. If an `ai-blueprint.json` exists in the workspace (produced by `boardgame-ai-architect`), read it first.
2. If no blueprint exists, briefly confirm the game's complexity tier (`T0`–`T4B`), player count, information model, hardware tier, and replay availability (or recommend running `boardgame-ai-architect` first if infrastructure choices are still unsettled).

### Step 2: Load Only the Relevant Archetype Recipe

Follow progressive disclosure—read **only** the 1–2 archetype files that match the blueprint's `archetype_reference`:

- **T0 / Tactical T1** (Chess, Checkers, Othello, Connect Four): [classic-search-and-nnue.md](./references/archetypes/classic-search-and-nnue.md)
- **Spatial T1 / Spatial T2** (Go, Hex, large-board abstracts & transferable KataGo techniques): [katago-and-alphazero.md](./references/archetypes/katago-and-alphazero.md)
- **T2A / T2B Light & Mid Euros** (Azul, Splendor, Cascadia, Ticket to Ride, Catan): [light-euro-fast-track.md](./references/archetypes/light-euro-fast-track.md)
- **T3A / T3B Imperfect-Info & Card Games** (Poker, Liar's Dice, Hanabi, Mahjong, Shedding/Trick-Taking): [imperfect-info-and-cards.md](./references/archetypes/imperfect-info-and-cards.md)
- **T4A Heavy Multi-Player Euros** (Economic network builders, card-and-tile engine builders, multi-resource Euros): [heavy-euro-hybrid-rl.md](./references/archetypes/heavy-euro-hybrid-rl.md)
- **T4B Massive-Content TCGs, Roguelike Deck-Builders & Auto-Battlers**: [massive-content-ppo-ctde.md](./references/archetypes/massive-content-ppo-ctde.md)

Cross-cutting reference guides:
- Always keep the cross-game guardrails from [engineering-invariants.md](./references/engineering-invariants.md) active regardless of archetype.
- For **any card-driven game** (deck-builders, card-engine Eurogames, multi-player auto-battlers, TCGs, or combinatorial card play—or whenever the blueprint lists `references/card-driven-training.md`), also read [card-driven-training.md](./references/card-driven-training.md) for entity-set candidate scoring, draw-luck variance control (CTDE + CRN), and two-timescale credit assignment.

### Step 3: Build & Gate the M0–M4 Training Roadmap

Read [roadmap-milestones.md](./references/roadmap-milestones.md) and adapt the five gated milestones to the user's exact game and compute tier:

- **M0 — Fidelity & Boundary Gate**: Rules parity (100% deterministic & byte/command matched), unified legal-action + prompt enumeration, zero-leakage policy test, version fingerprinting.
- **M1 — Evaluation Harness & Baselines**: Compute required paired, seat-rotated sample size BEFORE running any ablation; establish random, heuristic, and (if available) external holdout human test sets.
- **M2 — Minimal Closed Loop (Cold Start + Speed First)**: Wire batched GPU inference (or fast CPU search), simplest working model (small MLP / proposer / heuristic / GBDT), Playout Cap / segmented submission, and resumable checkpointing. Verify throughput before scaling.
- **M3 — Scale-Up & Bottleneck-Driven Iteration**: Profile throughput first; only change architectures (e.g., MLP → Entity Transformer / GNN) after a **value-headroom diagnostic** proves representation saturation. Use output-preserving (zero-initialized) surgery when extending inputs/layers.
- **M4 — Plateau Breaking & Lightweight Deployment**: Apply verified post-plateau levers (same-architecture ensemble distillation, selective test-time search, distilled fast opponent nets) and export bit-aligned CPU/WASM/JSON inference bundles.

### Step 4: Quantify Evaluation Power & Wall-Clock Budgets

Do not guess sample sizes or run durations—run the bundled calculators:

1. **Evaluation sample size, CI, and SPRT**:

```bash
# Required paired seat-rotated games to detect +0.03 win-share in a 4-player game
python3 ./scripts/eval_power.py sample-size --players 4 --delta 0.03 --paired

# Analyze observed paired results (outputs strict BETTER / WORSE / INCONCLUSIVE verdict)
python3 ./scripts/eval_power.py analyze --players 4 --games 1700 --mean-diff 0.045 --std-diff 0.40

# Sequential Probability Ratio Test for fast promotion gating
python3 ./scripts/eval_power.py sprt --wins 185 --losses 130 --draws 25 --elo0 0 --elo1 25
```

2. **Throughput & storage budget**:

```bash
python3 ./scripts/throughput_budget.py \
  --games-per-min 600 \
  --decisions-per-game 120 \
  --target-decisions 200000000 \
  --bytes-per-decision 400
```

### Step 5: Diagnose Plateaus, Regressions & Deployment Parity

- When training stalls, metrics diverge from live strength, or an ablation shows unclear results, consult [evaluation-and-diagnostics.md](./references/evaluation-and-diagnostics.md) and follow its diagnostic decision tree (Throughput → Intake/Staleness → Value-Headroom → Evaluation Noise → Distribution Shift) before trying exotic algorithmic tricks.
- When preparing production/browser/edge release, consult [deployment-and-distillation.md](./references/deployment-and-distillation.md).

## Validation Checklist

Before closing any training plan or diagnostic turn, confirm:
- [ ] Every milestone (`M0`–`M4`) has a measurable exit gate—no open-ended "train until good".
- [ ] Sample sizes for A/B experiments were computed via `eval_power.py`, and verdicts strictly use `BETTER` / `WORSE` / `INCONCLUSIVE`.
- [ ] Speed/throughput profiling precedes architecture or algorithmic complexity upgrades.
- [ ] Rejected experiments are documented cleanly and dead feature flags are pruned from the core training loop.
