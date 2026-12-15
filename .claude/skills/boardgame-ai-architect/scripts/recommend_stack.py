#!/usr/bin/env python3
"""Deterministic board game AI stack recommender and blueprint generator.

Maps a structured game profile, hardware compute tier, and data/engine status
into a concrete complexity tier (T0-T4B), engine integration pattern, primary
and ceiling training methodology (including Alpha-Beta/NNUE, KataGo, AlphaZero,
Gumbel AlphaZero, CMA-ES, GBDT+Search, CFR/DeepCFR/ReBeL, DMC, and PPO/CTDE),
and emits a handoff-ready ai-blueprint.json or Markdown report.

Zero external dependencies (Python 3.9+ stdlib only).
"""

from __future__ import annotations

import argparse
import json
from typing import Any, Dict, List, Tuple


def classify_complexity(game: Dict[str, Any]) -> str:
    players = int(game["player_count"])
    info = game["information_model"]
    stoch = game["stochasticity"]
    branch = game["branching_factor"]
    horizon = game["episode_length"]
    content = game["content_pool_size"]

    # 1. Bluffing / Nash-equilibrium critical imperfect information
    if info == "bluffing_critical":
        return "T3A"

    # 2. Cooperative hidden info (theory-of-mind conventions)
    if info == "cooperative_hidden":
        return "T3A"

    # 3. Massive interacting card/content pools (TCGs, roguelike deck-builders, auto-battlers)
    if content == "massive" or (horizon == "multi_phase_long" and content in ("medium", "massive")):
        return "T4B"

    # 4. Combinatorial card play (multi-card combo plays with hidden hands)
    if branch == "combinatorial" and info in ("heavy_hidden", "mild_hidden") and content in ("none", "small"):
        return "T3B"

    # 5. Perfect-information 2P deterministic abstracts & classics
    if players == 2 and info == "perfect" and stoch == "deterministic" and content == "none":
        if branch in ("tiny", "small") and horizon in ("short", "medium"):
            return "T0"
        return "T1"

    # 6. Heavy Eurogames (complex medium/large content, long horizon, large branching, or heavy hidden)
    if (
        content == "medium"
        or horizon in ("long", "multi_phase_long")
        or (branch in ("large", "combinatorial") and info in ("mild_hidden", "heavy_hidden"))
    ):
        return "T4A"

    # 7. Light/Mid Euros & family strategy games
    if stoch == "high" or (players >= 3 and info == "heavy_hidden"):
        return "T2B"
    return "T2A"


def select_engine_pattern(
    existing_engine: str,
    complexity_tier: str,
    content_pool_size: str,
    deployment_target: str,
) -> Tuple[str, List[str]]:
    warnings: List[str] = []

    if existing_engine == "ui_only":
        warnings.append(
            "UI-only / browser-plugin automation cannot drive RL or MCTS training loops. "
            "Build a verified headless rules engine first; reserve the UI bridge strictly for "
            "live inference deployment and replay collection."
        )
        if content_pool_size == "massive":
            return (
                "Pattern D: Declarative Orthogonal IR + Compiled Rust/C++ Kernel "
                "(with mandatory scenario & live-replay parity gates)",
                warnings,
            )
        return (
            "Pattern D: Clean Headless Compiled Engine (Rust/C++) validated against "
            "rulebook scenarios and external replay snapshots",
            warnings,
        )

    if existing_engine == "compiled_game_binary":
        return (
            "Pattern C: Presentation-Stripped Authoritative Host "
            "(load official rules assembly headlessly with binary IPC; avoid unverified rewrites)",
            warnings,
        )

    if existing_engine == "headless_compiled":
        return (
            "Pattern A: Authoritative Headless Compiled Reuse "
            "(expose thin GIL-free PyO3/nanobind batch API; zero rule drift)",
            warnings,
        )

    if existing_engine == "headless_script":
        if complexity_tier in ("T1", "T4A", "T4B") or deployment_target == "browser_wasm":
            return (
                "Pattern A -> B: Start on Authoritative Script Engine to validate pipeline & parity, "
                "then port hot loop to Byte-Identical Rust/C++ Core (keeping script engine as oracle; "
                "compile Rust core to WASM SIMD if deploying to browser)",
                warnings,
            )
        return (
            "Pattern A: Authoritative Headless Script Reuse "
            "(batched persistent stdio/JSONL worker with auto-reset; port to Rust only if CPU profiling proves bottleneck)",
            warnings,
        )

    # none_rules_only
    if content_pool_size == "massive":
        warnings.append(
            "Massive card pools (>250 interacting cards) should never hardcode ad-hoc control flow per card. "
            "Define a declarative orthogonal Card IR compiled to binary and verified by automated scenario suites."
        )
        return (
            "Pattern D: Declarative Orthogonal IR + Pure-Rust/C++ Kernel + Scenario Regression Gate",
            warnings,
        )
    if complexity_tier in ("T0", "T2A"):
        return (
            "Pattern D: Compact Compiled Headless Engine (Rust/C++) with deterministic RNG and rulebook unit tests",
            warnings,
        )
    return (
        "Pattern B: Fast Reference Engine (TS/Python) for rulebook verification -> "
        "Byte-Identical Compiled Rust/C++ Core for training throughput",
        warnings,
    )


def recommend(profile: Dict[str, Any]) -> Dict[str, Any]:
    game = profile["game_profile"]
    hw = profile["hardware_profile"]
    data = profile["data_profile"]

    tier = classify_complexity(game)
    compute = hw["compute_tier"]
    replays = data["human_replays"]
    players = int(game["player_count"])
    topology = game["topology"]
    branch = game["branching_factor"]
    deployment = game.get("deployment_target", "cpu_local")
    has_live_stats = bool(data.get("has_live_opponent_stats", False))
    info = game["information_model"]

    engine_pattern, warnings = select_engine_pattern(
        data["existing_engine"], tier, game["content_pool_size"], deployment
    )

    if replays != "none" and not data.get("replay_quality_verified", False):
        warnings.append(
            "Human replays have not passed authoritative re-simulation yet. Filter undo events, "
            "reject aborted games from terminal value targets, and split strictly by whole-game / seed-group."
        )

    if players >= 3:
        warnings.append(
            f"{players}-player games have high outcome variance (~0.44 win-share std in 4P). "
            "Use multi-seat value vectors (not 2P sign-flip), include a mild score-margin term to prevent "
            "giving up / feeding opponents, and compute required paired seat-rotated eval games with eval_power.py."
        )

    if info in ("heavy_hidden", "bluffing_critical", "cooperative_hidden"):
        warnings.append(
            "Enforce strict policy information boundary with an automated zero-privileged-input invariance test. "
            "Optional hidden state may feed a training-only CTDE critic, never exported to inference."
        )

    # Defaults that get specialized by tier x compute x data
    archetype_ref = "references/archetypes/heavy-euro-hybrid-rl.md"
    primary = ""
    ceiling = ""
    cold_start = ""
    model_family = ""
    search_strategy = ""
    param_budget = "0.5M-3M"

    if tier == "T0":
        archetype_ref = "references/archetypes/classic-search-and-nnue.md"
        primary = "Minimax + Alpha-Beta Pruning + Transposition Table + Lightweight Heuristic"
        ceiling = "Lightweight AlphaZero (small ResNet/CNN + MCTS)"
        cold_start = "Pure search & heuristics (no training data needed)"
        model_family = "Handcrafted eval (or tiny ResNet <300K params)"
        search_strategy = "Iterative-deepening Alpha-Beta with Zobrist transposition table"
        param_budget = "0 (or <300K for lightweight AlphaZero)"

    elif tier == "T1":
        if topology == "grid" and branch in ("medium", "large", "combinatorial"):
            archetype_ref = "references/archetypes/katago-and-alphazero.md"
            if compute == "T1_CPU_ONLY":
                primary = "Alpha-Beta / MCTS + CMA-ES Heuristic Tuning (upgrade to GPU for KataGo)"
                warnings.append(
                    "Large-branching spatial perfect-info games strongly favor KataGo, which requires at least a T2 GPU."
                )
            else:
                primary = (
                    "KataGo Paradigm (ResNet/Nested-Bottleneck + Global Pooling + "
                    "Playout Cap Randomization + Auxiliary Ownership/Score Heads + Policy Target Pruning)"
                )
            ceiling = "Distributed KataGo or Gumbel AlphaZero (strong low-sim policy improvement)"
            cold_start = "Pure Zero self-play with auxiliary score/ownership heads"
            model_family = "Spatial ResNet + Global Pooling (b6c96 -> b18c384 by GPU tier)"
            search_strategy = "PUCT MCTS with Playout Cap Randomization & Forced Playouts"
            param_budget = "1M-20M (scaled to GPU tier)"
        else:
            archetype_ref = "references/archetypes/classic-search-and-nnue.md"
            primary = "Alpha-Beta Pruning + NNUE (incrementally updatable shallow neural net)"
            ceiling = "Deep Alpha-Beta + large NNUE or Gumbel AlphaZero / KataGo hybrid"
            cold_start = "Heuristic Alpha-Beta self-play data -> NNUE supervised/TD distillation"
            model_family = "HalfKP / sparse-feature NNUE (int16 quantized for CPU SIMD)"
            search_strategy = "Iterative-deepening Alpha-Beta + Quiescence + Late Move Reductions"
            param_budget = "0.5M-15M sparse NNUE weights (microsecond CPU eval)"

    elif tier == "T2A":
        archetype_ref = "references/archetypes/light-euro-fast-track.md"
        if compute == "T1_CPU_ONLY":
            primary = "Expectimax / Determinized MCTS / Beam Search + CMA-ES Auto-Tuned Heuristic Weights"
            ceiling = "Lightweight AlphaZero / Gumbel AlphaZero (once a single GPU is available)"
            cold_start = "Domain heuristic (10-30 features) tuned via CMA-ES on fast compiled rollouts"
            model_family = "Parameterized heuristic or tiny MLP (<50K params)"
            search_strategy = "Expectimax or Determinized MCTS with chance-node branching cap"
            param_budget = "<50K params"
        else:
            primary = (
                "Lightweight AlphaZero / Gumbel AlphaZero with KataGo-style Playout Cap Randomization "
                "and Auxiliary Score-Margin Head"
            )
            ceiling = "Compact Entity Transformer + Multi-Seat IS-MCTS"
            cold_start = "Pure Zero self-play on fast Rust/C++ engine (hours to 2 days on 1 GPU)"
            model_family = "Compact Residual MLP (256x3) or small ResNet/Entity Net (<1M params)"
            search_strategy = "Determinized PUCT MCTS or Gumbel Sequential Halving (low-sim friendly)"
            param_budget = "0.2M-1.5M params"

    elif tier == "T2B":
        archetype_ref = "references/archetypes/light-euro-fast-track.md"
        if compute == "T1_CPU_ONLY":
            primary = "Shallow Sampled-World Lookahead + CMA-ES / GBDT Value Estimator"
            cold_start = "Heuristic rollouts -> offline GBDT value fit"
            model_family = "GBDT (<=500 trees, depth 4) or tuned heuristic"
            search_strategy = "Shallow 1-2 turn sampled-world lookahead"
            param_budget = "<50K params"
        else:
            primary = "Maskable PPO in Vectorized Environment with Historical Opponent Pool"
            cold_start = "Pure RL self-play (or brief BC warm-start if verified replays exist)"
            model_family = "Residual MLP or compact Entity Transformer (0.5M-2M params)"
            search_strategy = "Greedy policy (optional shallow IS-MCTS with public value head)"
            param_budget = "0.5M-2M params"
        ceiling = "Multi-Seat Value-Vector IS-MCTS AlphaZero or CTDE PPO"

    elif tier == "T3A":
        archetype_ref = "references/archetypes/imperfect-info-and-cards.md"
        if info == "cooperative_hidden":
            primary = "Off-Belief Learning (OBL) / Other-Play PPO + Bounded Test-Time Belief Search (SPARTA-style)"
            ceiling = "Multi-Agent OBL + Public Belief Search"
            cold_start = "Zero self-play with cross-play symmetry breaking (avoid brittle self-play conventions)"
            model_family = "Recurrent / Entity Transformer policy + belief head"
            search_strategy = "Exact or particle-filtered public-belief search at test time"
            param_budget = "1M-5M params"
        else:
            primary = "MCCFR / DeepCFR (or NFSP / PSRO if action space is large)"
            ceiling = "ReBeL (Public Belief State MDP value iteration + depth-limited subgame search)"
            cold_start = "Pure game-theoretic regret minimization (no naive PIMC)"
            model_family = "Tabular infoset regrets (small games) or Advantage + Strategy MLPs (DeepCFR)"
            search_strategy = "Depth-limited subgame resolving over public belief states"
            param_budget = "0.2M-5M params"
            warnings.append(
                "Bluffing-critical games suffer from Strategy Fusion under naive determinized MCTS. "
                "Use CFR/DeepCFR/ReBeL rather than standard PIMC."
            )

    elif tier == "T3B":
        archetype_ref = "references/archetypes/imperfect-info-and-cards.md"
        if replays in ("medium_thousands", "large_tens_of_thousands"):
            primary = "Large-Scale Supervised BC/SL Pretraining + Oracle/CTDE Auxiliary Features + PPO Fine-Tuning"
            cold_start = "Verified human replay SL (whole-game split) -> KL-anchored PPO"
        else:
            primary = "Deep Monte-Carlo (DMC) Self-Play with Parallel Actors (action-in-input Q-network)"
            cold_start = "Pure Zero DMC self-play (bypasses tree search over combinatorial moves)"
        ceiling = "SL/DMC Pretraining + Distributed RL (PPO/IMPALA) + Test-Time Belief Search"
        model_family = "LSTM / ResNet / Entity Card Encoder scoring (state, candidate_action)"
        search_strategy = "Direct argmax / greedy Q-selection (optional shallow belief rollouts)"
        param_budget = "1M-10M params"

    elif tier == "T4A":
        archetype_ref = "references/archetypes/heavy-euro-hybrid-rl.md"
        if compute == "T1_CPU_ONLY" or (deployment == "browser_wasm" and compute == "T1_CPU_ONLY"):
            primary = (
                "Zero-GPU Domain Lookahead (2-Turn / Opening / Continuation / Sampled-World Forecast) + "
                "Offline Supervised GBDT Residual Value Forest & Tiny-MLP Counterfactual Action Ranker"
            )
            ceiling = "Upgrade to T2 GPU for Entity/Graph Transformer + IS-MCTS or CRN-GRPO"
            cold_start = "Verified replays or self-play counterfactual exports -> deterministic CPU fit"
            model_family = "GBDT (HistGradientBoosting, <=500 trees) + tiny 1-hidden-layer MLP (48-64 units, JSON export)"
            search_strategy = "Bounded 2-turn / continuation / opponent-forecast lookahead in Rust/WASM"
            param_budget = "<50K params (zero-server browser deployable)"
        elif replays in ("small_hundreds", "medium_thousands", "large_tens_of_thousands"):
            primary = (
                "Verified Human SL / Hierarchical Action Proposer Cold Start + "
                "Same-Seed Low-Variance PPO / CRN-GRPO + CTDE Privileged Critic"
            )
            ceiling = (
                "Heterogeneous Graph / Entity Transformer + League Hybrid RL "
                "(CRN-GRPO + ExIt KL + Stratified SIL) + PUCT MCTS with Distilled Microsecond Opponent Net"
            )
            cold_start = "Archetype-balanced BC or 2-level Action Proposer (strict whole-game/seed-group split)"
            model_family = (
                "Start with compact MLP/Proposer -> upgrade to Hetero-GNN / Entity Transformer "
                "(d=128-256, <=3M params on T2)"
                if topology == "graph"
                else "Start with compact MLP/Proposer -> upgrade to Entity-Set Transformer + Candidate Attention"
            )
            search_strategy = (
                "Proposer pruning + policy forward (or PUCT IS-MCTS + distilled fast opponent net)"
            )
            param_budget = "0.5M-3M params (T2) / 5M-15M (T3)"
        else:
            primary = (
                "Pure Zero Multi-Seat IS-MCTS AlphaZero + KataGo-style Playout Cap Randomization "
                "(25% full search policy+value, 75% fast search value-only) + Score-Margin Utility"
            )
            ceiling = (
                "MLP pipeline first -> Value-Headroom Diagnostic -> "
                "Entity/Graph Transformer (trained from scratch on accumulated self-play buffer) + WASM SIMD deploy"
            )
            cold_start = "Pure Zero self-play (skip promotion gating; mix ~30% historical checkpoints)"
            model_family = "Phase 1: Residual MLP (512x4) -> Phase 2: Entity/Graph Transformer (d=128, 4L, ~1M params)"
            search_strategy = "Determinized IS-MCTS (PUCT c~0.5, 4-seat value vector + score-margin utility)"
            param_budget = "1M-3M params (fits 8 GB VRAM)"

    else:  # T4B
        archetype_ref = "references/archetypes/massive-content-ppo-ctde.md"
        if compute == "T1_CPU_ONLY":
            warnings.append(
                "T4B massive-content games cannot realistically be trained end-to-end with deep RL on T1 CPU-only hardware. "
                "Scope down to a curated small card subset, use heuristic/lookahead bots, or provision a T3/T4 GPU host."
            )
        if players >= 4 and has_live_stats:
            primary = (
                "Entity Transformer (ID + static + rule-text embeddings) + "
                "Multi-Stage KL-Anchored PPO against Reality-Calibrated Opponent Libraries"
            )
            cold_start = "Staged curriculum (simplified rules -> full content -> player view -> graded calibrated opponent libraries)"
            search_strategy = "Pure policy forward pass (<50ms/decision for real-time turn timers)"
        else:
            primary = (
                "Entity-Set Transformer + Dynamic Legal-Candidate Scoring (no fixed action head) + "
                "Async Segmented PPO + Dual-Chain GAE (tactical vs macro) + CTDE Privileged Critic"
            )
            cold_start = "Pure RL with snapshot/stage curriculum (or verified SL warm-start if large replay corpus exists)"
            search_strategy = "Greedy policy for bulk decisions + selective decision-time search (PIMC / IS-MCTS) on critical turns"
        ceiling = (
            "Large Entity Transformer (15M-30M params) + Same-Architecture Ensemble Distillation "
            "+ Selective Decision-Time Search"
        )
        model_family = "Entity-Set Transformer (d=256-384, 6-8L) with precomputed public deterministic previews"
        param_budget = "5M-20M (T3) / 18M-50M+ (T4)"

    if compute == "T2_CONSUMER_GPU_OR_MPS" and tier == "T4B":
        warnings.append(
            "Running T4B on a single consumer GPU (T2) requires aggressive scoping: restrict card pool/format first, "
            "cap network to <=3M params, and maximize CPU simulation workers."
        )

    supplementary_refs: List[str] = []
    if game["content_pool_size"] != "none" or topology == "entity_set":
        supplementary_refs.append("references/card-driven-training.md")

    decision = {
        "complexity_tier": tier,
        "archetype_reference": archetype_ref,
        "supplementary_references": supplementary_refs,
        "engine_integration_pattern": engine_pattern,
        "primary_methodology": primary,
        "ceiling_methodology": ceiling,
        "cold_start_strategy": cold_start,
        "model_family": model_family,
        "search_strategy": search_strategy,
        "max_param_budget": param_budget,
        "warnings": warnings,
    }

    return {
        "schema_version": "1.0",
        "game_profile": game,
        "hardware_profile": hw,
        "data_profile": data,
        "architecture_decision": decision,
    }


def format_markdown(bp: Dict[str, Any]) -> str:
    g = bp["game_profile"]
    h = bp["hardware_profile"]
    d = bp["data_profile"]
    a = bp["architecture_decision"]
    lines = [
        f"# AI Architecture Blueprint: {g['name']}",
        "",
        "## Input Profile",
        f"- **Game**: {g['player_count']}P | info=`{g['information_model']}` | stoch=`{g['stochasticity']}` | "
        f"branching=`{g['branching_factor']}` | horizon=`{g['episode_length']}` | content=`{g['content_pool_size']}` | topology=`{g['topology']}`",
        f"- **Target**: strength=`{g.get('target_strength', 'expert_competitive')}` | deploy=`{g.get('deployment_target', 'cpu_local')}`",
        f"- **Hardware**: `{h['compute_tier']}`",
        f"- **Data & Engine**: existing_engine=`{d['existing_engine']}` | human_replays=`{d['human_replays']}` | live_stats=`{d.get('has_live_opponent_stats', False)}`",
        "",
        "## Recommended Technical Stack",
        f"- **Complexity Tier**: `{a['complexity_tier']}`",
        f"- **Trainer Archetype Recipe**: `{a['archetype_reference']}`",
        *(
            [f"- **Supplementary Guides**: {', '.join(f'`{r}`' for r in a['supplementary_references'])}"]
            if a.get("supplementary_references")
            else []
        ),
        f"- **Engine Integration**: {a['engine_integration_pattern']}",
        f"- **Primary Methodology**: {a['primary_methodology']}",
        f"- **Ceiling Methodology**: {a['ceiling_methodology']}",
        f"- **Cold-Start Strategy**: {a['cold_start_strategy']}",
        f"- **Model Family**: {a['model_family']}",
        f"- **Inference Search**: {a['search_strategy']}",
        f"- **Parameter Budget**: {a['max_param_budget']}",
    ]
    if a["warnings"]:
        lines.append("")
        lines.append("## Guardrails & Warnings")
        for w in a["warnings"]:
            lines.append(f"- {w}")
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Recommend board game AI stack and generate ai-blueprint.json."
    )
    parser.add_argument("--input", help="Optional JSON file containing game/hardware/data profiles.")
    parser.add_argument("--name", default="Untitled Board Game")
    parser.add_argument("--players", type=int, default=2)
    parser.add_argument(
        "--info",
        choices=["perfect", "mild_hidden", "heavy_hidden", "bluffing_critical", "cooperative_hidden"],
        default="mild_hidden",
    )
    parser.add_argument(
        "--stochasticity",
        choices=["deterministic", "low", "moderate", "high"],
        default="low",
    )
    parser.add_argument(
        "--branching",
        choices=["tiny", "small", "medium", "large", "combinatorial"],
        default="medium",
    )
    parser.add_argument(
        "--horizon",
        choices=["short", "medium", "long", "multi_phase_long"],
        default="medium",
    )
    parser.add_argument(
        "--content",
        choices=["none", "small", "medium", "massive"],
        default="small",
    )
    parser.add_argument(
        "--topology",
        choices=["grid", "graph", "entity_set", "tabular_resource", "hybrid"],
        default="hybrid",
    )
    parser.add_argument(
        "--target-strength",
        choices=["casual_bot", "strong_club", "expert_competitive", "superhuman"],
        default="expert_competitive",
    )
    parser.add_argument(
        "--deployment",
        choices=["browser_wasm", "cpu_local", "gpu_server", "research_offline"],
        default="cpu_local",
    )
    parser.add_argument(
        "--compute-tier",
        choices=["T1_CPU_ONLY", "T2_CONSUMER_GPU_OR_MPS", "T3_WORKSTATION_GPU", "T4_MULTI_GPU_CLUSTER"],
        default="T2_CONSUMER_GPU_OR_MPS",
    )
    parser.add_argument(
        "--replays",
        choices=["none", "small_hundreds", "medium_thousands", "large_tens_of_thousands"],
        default="none",
    )
    parser.add_argument("--replay-verified", action="store_true")
    parser.add_argument(
        "--engine",
        choices=["headless_compiled", "headless_script", "compiled_game_binary", "none_rules_only", "ui_only"],
        default="none_rules_only",
    )
    parser.add_argument("--has-live-stats", action="store_true")
    parser.add_argument("--format", choices=["markdown", "json"], default="markdown")
    parser.add_argument("--out", help="Optional output file path.")
    args = parser.parse_args()

    if args.input:
        with open(args.input, "r", encoding="utf-8") as f:
            profile = json.load(f)
    else:
        profile = {
            "game_profile": {
                "name": args.name,
                "player_count": args.players,
                "information_model": args.info,
                "stochasticity": args.stochasticity,
                "branching_factor": args.branching,
                "episode_length": args.horizon,
                "content_pool_size": args.content,
                "topology": args.topology,
                "target_strength": args.target_strength,
                "deployment_target": args.deployment,
            },
            "hardware_profile": {
                "compute_tier": args.compute_tier,
            },
            "data_profile": {
                "human_replays": args.replays,
                "replay_quality_verified": bool(args.replay_verified),
                "existing_engine": args.engine,
                "has_live_opponent_stats": bool(args.has_live_stats),
            },
        }

    blueprint = recommend(profile)
    rendered = (
        json.dumps(blueprint, indent=2)
        if args.format == "json"
        else format_markdown(blueprint)
    )
    if args.out:
        with open(args.out, "w", encoding="utf-8") as f:
            f.write(rendered + "\n")
    else:
        print(rendered)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
