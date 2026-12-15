#!/usr/bin/env python3
"""Statistical power, paired-match analysis, and SPRT calculator for board game AI.

Zero external dependencies (Python 3.9+ stdlib only). Enforces statistically
sound evaluation with strict three-state verdicts: BETTER, WORSE, INCONCLUSIVE.
"""

from __future__ import annotations

import argparse
import json
import math
from typing import Any, Dict


def norm_cdf(x: float) -> float:
    return 0.5 * (1.0 + math.erf(x / math.sqrt(2.0)))


def norm_ppf(p: float) -> float:
    """Inverse standard normal CDF via bisection (accurate to <1e-9)."""
    if not (0.0 < p < 1.0):
        raise ValueError("Probability p must be strictly in (0, 1)")
    lo, hi = -10.0, 10.0
    for _ in range(80):
        mid = 0.5 * (lo + hi)
        if norm_cdf(mid) < p:
            lo = mid
        else:
            hi = mid
    return 0.5 * (lo + hi)


def elo_from_score(score: float) -> float:
    clamped = min(max(score, 1e-6), 1.0 - 1e-6)
    return -400.0 * math.log10((1.0 / clamped) - 1.0)


def score_from_elo(elo: float) -> float:
    return 1.0 / (1.0 + 10.0 ** (-elo / 400.0))


def calc_sample_size(
    players: int,
    delta: float,
    std: float | None,
    alpha: float,
    power: float,
    paired: bool,
    pairing_corr: float,
    rotations: int | None,
) -> Dict[str, Any]:
    if players < 1:
        raise ValueError("players must be >= 1")
    if delta <= 0:
        raise ValueError("delta must be > 0")
    if not (0.0 < alpha < 0.5):
        raise ValueError("alpha must be in (0, 0.5)")
    if not (0.5 <= power < 1.0):
        raise ValueError("power must be in [0.5, 1.0)")
    if not (0.0 <= pairing_corr < 0.99):
        raise ValueError("pairing_corr must be in [0, 0.99)")

    baseline = 0.5 if players <= 2 else (1.0 / players)
    # Default per-game standard deviation for binary/win-share outcome
    inferred_std = std if std is not None else math.sqrt(baseline * (1.0 - baseline))
    z_alpha = norm_ppf(1.0 - alpha / 2.0)
    z_beta = norm_ppf(power)

    # Unpaired single-seat vs baseline fair-share benchmark
    unpaired_games = math.ceil(((z_alpha + z_beta) * inferred_std / delta) ** 2)

    # Paired seat-rotated evaluation on identical deals/seeds:
    # Seed pairing reduces per-game variance by factor (1 - rho).
    # Round total games up to a clean multiple of seat rotations for exact symmetry.
    rot = rotations if rotations is not None else (2 if players <= 2 else players)
    if paired:
        raw_paired_games = math.ceil(unpaired_games * (1.0 - pairing_corr))
        unique_seeds = math.ceil(raw_paired_games / max(1, rot))
        recommended_total_games = unique_seeds * max(1, rot)
    else:
        unique_seeds = unpaired_games
        recommended_total_games = unpaired_games

    return {
        "mode": "sample-size",
        "players": players,
        "fair_win_share": round(baseline, 4),
        "assumed_per_game_std": round(inferred_std, 4),
        "min_detectable_effect": delta,
        "alpha": alpha,
        "power": power,
        "paired": paired,
        "pairing_correlation": pairing_corr if paired else 0.0,
        "unpaired_games_required": unpaired_games,
        "recommended_seat_rotations": rot,
        "recommended_unique_seeds": unique_seeds,
        "recommended_total_games": recommended_total_games,
        "formula": (
            "paired_games = ceil(unpaired_games * (1 - rho)) rounded up to a multiple of seat rotations"
            if paired
            else "unpaired_games = ceil(((z_alpha/2 + z_beta) * sigma / delta)^2)"
        ),
        "note": (
            "If an experiment runs fewer games than required and yields a non-significant result, "
            "report INCONCLUSIVE — never claim 'no effect'."
        ),
    }


def analyze_wdl(
    wins: int,
    losses: int,
    draws: int,
    players: int,
    null_rate: float | None,
    alpha: float,
    mde: float | None,
) -> Dict[str, Any]:
    total = wins + losses + draws
    if total <= 0:
        raise ValueError("Total games must be > 0")
    null_p = null_rate if null_rate is not None else (0.5 if players <= 2 else 1.0 / players)
    score = (wins + 0.5 * draws) / total

    # Trinomial variance of score in {0, 0.5, 1}
    mean_sq = (wins * 1.0 + draws * 0.25) / total
    var = max(mean_sq - score * score, 1e-12)
    se = math.sqrt(var / total)
    z_crit = norm_ppf(1.0 - alpha / 2.0)
    ci_lo = score - z_crit * se
    ci_hi = score + z_crit * se

    z_stat = (score - null_p) / se
    p_val = 2.0 * (1.0 - norm_cdf(abs(z_stat)))

    if p_val < alpha and score > null_p:
        verdict = "BETTER"
    elif p_val < alpha and score < null_p:
        verdict = "WORSE"
    else:
        verdict = "INCONCLUSIVE"

    result: Dict[str, Any] = {
        "mode": "analyze-wdl",
        "games": total,
        "wins": wins,
        "losses": losses,
        "draws": draws,
        "score": round(score, 5),
        "null_rate": round(null_p, 5),
        "diff": round(score - null_p, 5),
        "se": round(se, 5),
        "ci_95": [round(ci_lo, 5), round(ci_hi, 5)],
        "z_stat": round(z_stat, 4),
        "p_value": round(p_val, 6),
        "alpha": alpha,
        "verdict": verdict,
    }
    if players == 2 and abs(null_p - 0.5) < 1e-6:
        result["elo_diff"] = round(elo_from_score(score), 2)
        result["elo_ci_95"] = [
            round(elo_from_score(max(1e-4, ci_lo)), 2),
            round(elo_from_score(min(1.0 - 1e-4, ci_hi)), 2),
        ]
    if mde is not None:
        result["rules_out_mde"] = (ci_hi - null_p) < mde and (null_p - ci_lo) < mde
    return result


def analyze_paired_diff(
    games: int,
    mean_diff: float,
    std_diff: float,
    alpha: float,
    mde: float | None,
) -> Dict[str, Any]:
    if games <= 1:
        raise ValueError("games must be > 1")
    if std_diff <= 0:
        raise ValueError("std_diff must be > 0")
    se = std_diff / math.sqrt(games)
    z_crit = norm_ppf(1.0 - alpha / 2.0)
    ci_lo = mean_diff - z_crit * se
    ci_hi = mean_diff + z_crit * se
    z_stat = mean_diff / se
    p_val = 2.0 * (1.0 - norm_cdf(abs(z_stat)))

    if p_val < alpha and mean_diff > 0:
        verdict = "BETTER"
    elif p_val < alpha and mean_diff < 0:
        verdict = "WORSE"
    else:
        verdict = "INCONCLUSIVE"

    result: Dict[str, Any] = {
        "mode": "analyze-paired-diff",
        "games": games,
        "mean_diff": round(mean_diff, 5),
        "std_diff": round(std_diff, 5),
        "se": round(se, 5),
        "ci_95": [round(ci_lo, 5), round(ci_hi, 5)],
        "z_stat": round(z_stat, 4),
        "p_value": round(p_val, 6),
        "alpha": alpha,
        "verdict": verdict,
    }
    if mde is not None:
        result["rules_out_mde"] = abs(ci_lo) < mde and abs(ci_hi) < mde
    return result


def calc_sprt(
    wins: int,
    losses: int,
    draws: int,
    elo0: float,
    elo1: float,
    alpha: float,
    beta: float,
) -> Dict[str, Any]:
    total = wins + losses + draws
    if total <= 0:
        raise ValueError("Total games must be > 0")
    if elo1 <= elo0:
        raise ValueError("elo1 must be strictly greater than elo0")

    s0 = score_from_elo(elo0)
    s1 = score_from_elo(elo1)
    s_obs = (wins + 0.5 * draws) / total

    # Empirical variance of trinomial score
    mean_sq = (wins * 1.0 + draws * 0.25) / total
    var = max(mean_sq - s_obs * s_obs, 1e-6)

    # Normal-approximation SPRT LLR (standard chess/board-game engine formulation)
    llr = total * ((s_obs - s0) ** 2 - (s_obs - s1) ** 2) / (2.0 * var)
    # Sign note: closer to s1 => (s_obs-s0)^2 > (s_obs-s1)^2 => positive LLR
    lower = math.log(beta / (1.0 - alpha))
    upper = math.log((1.0 - beta) / alpha)

    if llr >= upper:
        decision = "ACCEPT_H1_PROMOTE"
    elif llr <= lower:
        decision = "ACCEPT_H0_REJECT"
    else:
        decision = "CONTINUE"

    return {
        "mode": "sprt",
        "games": total,
        "wins": wins,
        "losses": losses,
        "draws": draws,
        "observed_score": round(s_obs, 5),
        "observed_elo": round(elo_from_score(s_obs), 2),
        "elo0": elo0,
        "elo1": elo1,
        "llr": round(llr, 4),
        "lower_bound": round(lower, 4),
        "upper_bound": round(upper, 4),
        "decision": decision,
    }


def format_markdown(data: Dict[str, Any]) -> str:
    mode = data["mode"]
    lines = [f"## Evaluation Statistical Report (`{mode}`)", ""]
    for k, v in data.items():
        if k == "mode":
            continue
        lines.append(f"- **{k}**: `{v}`")
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Statistical power, paired analysis, and SPRT calculator for board game AI."
    )
    parser.add_argument("--format", choices=["markdown", "json"], default="markdown")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_ss = sub.add_parser("sample-size", help="Compute required evaluation games for target MDE.")
    p_ss.add_argument("--players", type=int, default=2, help="Number of players (1-8).")
    p_ss.add_argument("--delta", type=float, required=True, help="Minimum detectable effect (e.g., 0.03 win-share or 2.0 VP).")
    p_ss.add_argument("--std", type=float, default=None, help="Per-game std (auto-inferred for win-share if omitted).")
    p_ss.add_argument("--alpha", type=float, default=0.05)
    p_ss.add_argument("--power", type=float, default=0.80)
    p_ss.add_argument("--paired", action="store_true", help="Use paired duplicate-seed / mirrored design.")
    p_ss.add_argument("--pairing-corr", type=float, default=0.30, help="Expected seed correlation in paired design (default 0.30).")
    p_ss.add_argument("--rotations", type=int, default=None, help="Seat rotations per seed.")

    p_an = sub.add_parser("analyze", help="Analyze observed WDL or paired difference results.")
    p_an.add_argument("--players", type=int, default=2)
    p_an.add_argument("--wins", type=int, default=None)
    p_an.add_argument("--losses", type=int, default=None)
    p_an.add_argument("--draws", type=int, default=0)
    p_an.add_argument("--null-rate", type=float, default=None)
    p_an.add_argument("--games", type=int, default=None)
    p_an.add_argument("--mean-diff", type=float, default=None)
    p_an.add_argument("--std-diff", type=float, default=None)
    p_an.add_argument("--alpha", type=float, default=0.05)
    p_an.add_argument("--mde", type=float, default=None, help="Optional MDE to check if CI rules it out.")

    p_sp = sub.add_parser("sprt", help="Compute SPRT stopping decision for 2P promotion gating.")
    p_sp.add_argument("--wins", type=int, required=True)
    p_sp.add_argument("--losses", type=int, required=True)
    p_sp.add_argument("--draws", type=int, default=0)
    p_sp.add_argument("--elo0", type=float, default=0.0)
    p_sp.add_argument("--elo1", type=float, default=25.0)
    p_sp.add_argument("--alpha", type=float, default=0.05)
    p_sp.add_argument("--beta", type=float, default=0.05)

    args = parser.parse_args()

    if args.cmd == "sample-size":
        out = calc_sample_size(
            players=args.players,
            delta=args.delta,
            std=args.std,
            alpha=args.alpha,
            power=args.power,
            paired=args.paired,
            pairing_corr=args.pairing_corr,
            rotations=args.rotations,
        )
    elif args.cmd == "analyze":
        if args.wins is not None and args.losses is not None:
            out = analyze_wdl(
                wins=args.wins,
                losses=args.losses,
                draws=args.draws,
                players=args.players,
                null_rate=args.null_rate,
                alpha=args.alpha,
                mde=args.mde,
            )
        elif args.games is not None and args.mean_diff is not None and args.std_diff is not None:
            out = analyze_paired_diff(
                games=args.games,
                mean_diff=args.mean_diff,
                std_diff=args.std_diff,
                alpha=args.alpha,
                mde=args.mde,
            )
        else:
            parser.error("Provide either (--wins and --losses) OR (--games, --mean-diff, and --std-diff).")
    else:
        out = calc_sprt(
            wins=args.wins,
            losses=args.losses,
            draws=args.draws,
            elo0=args.elo0,
            elo1=args.elo1,
            alpha=args.alpha,
            beta=args.beta,
        )

    print(json.dumps(out, indent=2) if args.format == "json" else format_markdown(out))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
