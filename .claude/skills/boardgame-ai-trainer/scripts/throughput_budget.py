#!/usr/bin/env python3
"""Wall-clock, simulation throughput, and storage budget estimator for board game AI.

Zero external dependencies (Python 3.9+ stdlib only). Helps size self-play/RL
iterations, Playout Cap savings, rolling disk footprints, and CPU vs GPU bottlenecks.
"""

from __future__ import annotations

import argparse
import json
import math
from typing import Any, Dict, List


def estimate_budget(
    games_per_min: float | None,
    decisions_per_sec: float | None,
    decisions_per_game: float,
    target_decisions: int,
    games_per_iter: int,
    window_iters: int,
    bytes_per_decision: int,
    full_sim_frac: float,
    full_sims: int,
    fast_sims: int,
    gpu_util_pct: float | None,
) -> Dict[str, Any]:
    if decisions_per_game <= 0:
        raise ValueError("decisions_per_game must be > 0")
    if target_decisions <= 0:
        raise ValueError("target_decisions must be > 0")
    if games_per_min is None and decisions_per_sec is None:
        raise ValueError("Provide either --games-per-min or --decisions-per-sec")

    if decisions_per_sec is not None:
        dps = float(decisions_per_sec)
        gpm = (dps * 60.0) / decisions_per_game
    else:
        gpm = float(games_per_min)  # type: ignore[arg-type]
        dps = (gpm * decisions_per_game) / 60.0

    if dps <= 0:
        raise ValueError("Throughput must be > 0")

    target_games = math.ceil(target_decisions / decisions_per_game)
    wall_seconds = target_decisions / dps
    wall_hours = wall_seconds / 3600.0
    wall_days = wall_hours / 24.0

    iter_decisions = games_per_iter * decisions_per_game
    total_iters = math.ceil(target_decisions / max(1.0, iter_decisions))
    mins_per_iter = games_per_iter / gpm

    gb_per_iter = (iter_decisions * bytes_per_decision) / (1024 ** 3)
    total_raw_gb = (target_decisions * bytes_per_decision) / (1024 ** 3)
    rolling_window_gb = gb_per_iter * min(window_iters, total_iters)

    # Playout Cap Randomization math (if MCTS sims provided)
    avg_sims = full_sim_frac * full_sims + (1.0 - full_sim_frac) * fast_sims
    pcr_speedup = (full_sims / avg_sims) if (full_sims > 0 and avg_sims > 0) else 1.0

    diagnostics: List[str] = []
    if gpu_util_pct is not None:
        if gpu_util_pct < 40:
            diagnostics.append(
                f"GPU utilization is low ({gpu_util_pct:.0f}%): simulation/encoding/IPC on CPU is the bottleneck. "
                "Batch inference requests and consider porting hot rules/search loops to Rust/C++ before tuning network speed."
            )
        elif gpu_util_pct < 75:
            diagnostics.append(
                f"GPU utilization is moderate ({gpu_util_pct:.0f}%): balanced regime; check worker count, "
                "CUDA graphs, and pinned memory transfers."
            )
        else:
            diagnostics.append(
                f"GPU utilization is high ({gpu_util_pct:.0f}%): GPU-bound regime. Compact architectures "
                "(e.g., smaller Entity Transformer), bf16/TF32, or Playout Cap Randomization will yield the best wall-clock gains."
            )

    if total_raw_gb > 200 and rolling_window_gb < total_raw_gb * 0.5:
        diagnostics.append(
            f"Unpruned trajectories would consume {total_raw_gb:.1f} GB; enforce a {window_iters}-iteration "
            f"rolling window ({rolling_window_gb:.1f} GB) and archive only milestone checkpoints."
        )
    if wall_days > 21:
        diagnostics.append(
            f"Projected wall-clock ({wall_days:.1f} days) exceeds 3 weeks. Prioritize a 3x-6x engine speedup "
            "(compiled Rust/C++ + batched GPU inference) or reduce per-move search via Playout Cap / Gumbel."
        )

    return {
        "throughput": {
            "games_per_min": round(gpm, 2),
            "decisions_per_sec": round(dps, 2),
            "decisions_per_game": decisions_per_game,
        },
        "schedule": {
            "target_decisions": target_decisions,
            "target_games": target_games,
            "games_per_iter": games_per_iter,
            "total_iterations": total_iters,
            "minutes_per_iter": round(mins_per_iter, 2),
            "estimated_wall_hours": round(wall_hours, 2),
            "estimated_wall_days": round(wall_days, 2),
        },
        "playout_cap": {
            "full_sim_fraction": full_sim_frac,
            "full_sims": full_sims,
            "fast_sims": fast_sims,
            "effective_avg_sims_per_decision": round(avg_sims, 2),
            "compute_speedup_vs_always_full": round(pcr_speedup, 2),
        },
        "storage": {
            "bytes_per_decision": bytes_per_decision,
            "gb_per_iter": round(gb_per_iter, 3),
            "rolling_window_iters": window_iters,
            "rolling_window_gb": round(rolling_window_gb, 2),
            "unpruned_total_gb": round(total_raw_gb, 2),
        },
        "diagnostics": diagnostics,
    }


def format_markdown(data: Dict[str, Any]) -> str:
    t = data["throughput"]
    s = data["schedule"]
    p = data["playout_cap"]
    st = data["storage"]
    lines = [
        "## Throughput & Resource Budget Estimate",
        "",
        f"- **Throughput**: `{t['games_per_min']} games/min` (`{t['decisions_per_sec']} decisions/sec`, ~{t['decisions_per_game']} decisions/game)",
        f"- **Target Budget**: `{s['target_decisions']:,}` decisions (~`{s['target_games']:,}` games, `{s['total_iterations']:,}` iters @ `{s['games_per_iter']}` games/iter)",
        f"- **Wall-Clock Estimate**: `{s['minutes_per_iter']} min/iter` -> **`{s['estimated_wall_hours']} hours` (`{s['estimated_wall_days']} days`)**",
        f"- **Playout Cap Efficiency**: avg `{p['effective_avg_sims_per_decision']}` sims/decision (`{p['compute_speedup_vs_always_full']}x` faster than always `{p['full_sims']}` sims)",
        f"- **Storage**: `{st['gb_per_iter']} GB/iter` | rolling `{st['rolling_window_iters']}`-iter window = **`{st['rolling_window_gb']} GB`** (unpruned total = `{st['unpruned_total_gb']} GB`)",
    ]
    if data["diagnostics"]:
        lines.append("")
        lines.append("### Bottleneck & Ops Diagnostics")
        for d in data["diagnostics"]:
            lines.append(f"- {d}")
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Estimate wall-clock, iteration cadence, and disk budgets for board game AI training."
    )
    parser.add_argument("--games-per-min", type=float, default=None)
    parser.add_argument("--decisions-per-sec", type=float, default=None)
    parser.add_argument("--decisions-per-game", type=float, default=100.0)
    parser.add_argument("--target-decisions", type=int, default=100_000_000)
    parser.add_argument("--games-per-iter", type=int, default=1000)
    parser.add_argument("--window-iters", type=int, default=12)
    parser.add_argument("--bytes-per-decision", type=int, default=350)
    parser.add_argument("--full-sim-frac", type=float, default=0.25)
    parser.add_argument("--full-sims", type=int, default=200)
    parser.add_argument("--fast-sims", type=int, default=50)
    parser.add_argument("--gpu-util-pct", type=float, default=None)
    parser.add_argument("--format", choices=["markdown", "json"], default="markdown")
    args = parser.parse_args()

    report = estimate_budget(
        games_per_min=args.games_per_min,
        decisions_per_sec=args.decisions_per_sec,
        decisions_per_game=args.decisions_per_game,
        target_decisions=args.target_decisions,
        games_per_iter=args.games_per_iter,
        window_iters=args.window_iters,
        bytes_per_decision=args.bytes_per_decision,
        full_sim_frac=args.full_sim_frac,
        full_sims=args.full_sims,
        fast_sims=args.fast_sims,
        gpu_util_pct=args.gpu_util_pct,
    )
    print(json.dumps(report, indent=2) if args.format == "json" else format_markdown(report))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
