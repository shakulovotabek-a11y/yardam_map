---
name: boardgame-ai-architect
description: >-
  Assess feasibility, probe local training hardware, select game-engine integration patterns,
  audit data and information boundaries, and choose the optimal AI paradigm (Alpha-Beta/NNUE,
  KataGo, AlphaZero/Gumbel, CMA-ES, GBDT+Search, CFR/DeepCFR, DMC, or PPO/CTDE) for any tabletop
  or board game. Use this skill when starting a new board game AI project, evaluating whether a
  game is feasible to train on available hardware, deciding how to integrate or build a headless
  simulator, or choosing between heuristics, human imitation learning, and zero self-play.
---

# Board Game AI Architect

Design the **infrastructure, feasibility envelope, and technical stack** for a tabletop or board game AI before writing training code. Produce a concrete, handoff-ready `ai-blueprint.json` (and concise summary) that can feed directly into `boardgame-ai-trainer`.

Respond in the user's language while preserving canonical technical terms (e.g., `IS-MCTS`, `KataGo`, `Playout Cap`, `CTDE`, `PPO`, `NNUE`, `CFR`).

## Workflow

Execute these five phases in order. Do not skip hardware probing or engine fidelity assessment.

### Step 1: Collect the Game & Goal Profile

Gather (or infer from the user's codebase if one is open) the game's structural dimensions:

1. **Players & Payoff**: 1P PvE, 2P zero-sum, or 3–8P free-for-all / team / cooperative.
2. **Information Model**:
   - `perfect`: full board visibility (e.g., Chess, Go, Othello, Hex)
   - `mild_hidden`: public board + random bag/deck/draft (e.g., Azul, Splendor, Cascadia)
   - `heavy_hidden`: private hands/decks/hidden objectives with long-horizon planning (e.g., modern Eurogames, TCGs, deck-builders)
   - `bluffing_critical`: mixed strategies & deception are core to optimality (e.g., Poker, Liar's Dice, Coup)
   - `cooperative_hidden`: shared payoff requiring theory-of-mind conventions (e.g., Hanabi)
3. **Stochasticity**: `deterministic`, `low`, `moderate`, or `high`.
4. **Action Space & Branching**: `tiny` (<15), `small` (15–60), `medium` (60–250), `large` (250–1,000+ or multi-step prompts), or `combinatorial` (subset/card-combo explosion).
5. **Episode Horizon**: `short` (<40 decisions), `medium` (40–150), `long` (150–400), or `multi_phase_long` (400–1,000+ across distinct tactical & macro phases).
6. **Content Pool Size**: `none` (fixed abstract rules), `small` (<50 unique cards/tiles), `medium` (50–250), or `massive` (250–10,000+ interacting cards/effects).
7. **Spatial / Relational Topology**: `grid`, `graph`, `entity_set`, `tabular_resource`, or `hybrid`.
8. **Target Strength & Deployment**: casual bot vs club vs competitive vs superhuman; browser WASM vs local CPU vs GPU server; strict per-move latency budget.

### Step 2: Probe the Local Training Environment

Run the bundled hardware probe rather than guessing hardware limits:

```bash
python3 ./scripts/probe_hardware.py --format markdown
```

Read [hardware-sizing.md](./references/hardware-sizing.md) to map the detected compute tier (`T1_CPU_ONLY`, `T2_CONSUMER_GPU_OR_MPS`, `T3_WORKSTATION_GPU`, `T4_MULTI_GPU_CLUSTER`) to realistic parameter caps, throughput targets, memory/disk limits, and OS-specific pitfalls (e.g., background power throttling, unified memory pressure, VRAM leaks).

If the user plans to rent cloud GPUs instead of training locally, record both local dev hardware and planned cloud tier explicitly.

### Step 3: Audit Engine Integration & Data Availability

1. Inspect what exists today: compiled headless engine, scripted headless engine (TS/Python), closed compiled game binary, rules-only specification, or UI-only client.
2. Consult [engine-integration.md](./references/engine-integration.md) to select an integration pattern:
   - **Prefer reusing an authoritative headless engine** or pairing an authoritative reference engine with a **byte-identical compiled fast engine** (Rust/C++).
   - **Never recommend UI/DOM/browser-plugin automation for online RL/MCTS sampling** — reserve UI bridges strictly for inference deployment and human replay collection.
   - **Never skip parity testing** on rewritten simulators: even 1–5% rule divergence destroys learning signal once the policy becomes strong.
3. Consult [data-and-boundaries.md](./references/data-and-boundaries.md) if human replays exist or if hidden information is present. Audit:
   - Replay count, completeness, undo/rollback filtering, and whole-game/seed-group train-validation splitting.
   - Strict policy observation boundary (no RNG seed, draw order, or opponent private hand leakage) vs optional training-only **CTDE** privileged critic.

### Step 4: Select the Complexity Tier & Technical Stack

1. Read [selection-matrix.md](./references/selection-matrix.md) to match the game's complexity tier (`T0` through `T4B`) with hardware and data availability.
2. If the game has a non-trivial unique card/tile pool (`content_pool_size != none`) or dynamic card hands/drafts, also read [card-driven-architecture.md](./references/card-driven-architecture.md) to apply the 4-part card representation contract, precomputed public consequences, unified prompt enumeration, and the 4-quadrant card-game paradigm split.
3. Run the deterministic stack recommender to cross-check your architectural selection and generate a structured draft blueprint:

```bash
python3 ./scripts/recommend_stack.py \
  --name "<GameName>" \
  --players 4 \
  --info heavy_hidden \
  --stochasticity moderate \
  --branching large \
  --horizon long \
  --content medium \
  --topology graph \
  --compute-tier T2_CONSUMER_GPU_OR_MPS \
  --replays small_hundreds \
  --engine headless_script \
  --deployment browser_wasm \
  --format markdown
```

(Pass `--format json --out ai-blueprint.json` to emit the machine-readable handoff file.)

3. Explicitly justify **why simpler or heavier alternatives were rejected** (e.g., why KataGo fits a large-board 2P spatial game while pure Alpha-Beta+NNUE beats it on tactical chess-like games, or why Zero-GPU Search + GBDT/Tiny-MLP beats deep RL on a CPU-only budget).

### Step 5: Deliver the Feasibility & Architecture Blueprint

Present a concise Architecture Decision Report containing:
- **Feasibility Verdict**: `GO`, `GO_WITH_SCOPING` (list concrete simplifications), or `BLOCKED` (identify missing prerequisite, e.g., no faithful headless engine).
- **Hardware & Cost Plan**: Detected tier, expected wall-clock duration, RAM/VRAM/disk budget.
- **Engine Integration Plan**: Chosen pattern + mandatory parity verification gate.
- **Cold-Start & Learning Stack**: Exact primary path (fast path to first strong baseline) and optional ceiling path (once bottleneck diagnosis justifies scaling).
- **Handoff Artifact**: Write `ai-blueprint.json` (when working inside a project workspace) and recommend invoking `boardgame-ai-trainer` to execute the M0–M4 training roadmap.

## Validation Checklist

Before finalizing your blueprint, verify:
- [ ] `probe_hardware.py` was executed (or cloud tier explicitly confirmed by the user).
- [ ] Engine integration has a concrete fidelity/parity verification gate (zero unverified approximate rewrites).
- [ ] Cold-start choice (pure heuristics / CMA-ES / human BC / pure Zero self-play) matches both hardware tier and replay quality.
- [ ] Information boundary and deployment latency constraints are compatible with the chosen search + model size.
- [ ] Output blueprint is self-consistent and ready for `boardgame-ai-trainer`.
