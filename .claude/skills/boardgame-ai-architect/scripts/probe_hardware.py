#!/usr/bin/env python3
"""Cross-platform local hardware and toolchain probe for board game AI training.

Zero external dependencies (Python 3.9+ stdlib only). Detects CPU, RAM, disk,
NVIDIA CUDA GPUs, Apple Silicon MPS, AMD ROCm, and core training toolchains,
then classifies the host into a practical compute tier (T1-T4).
"""

from __future__ import annotations

import argparse
import json
import os
import platform
import shutil
import subprocess
import sys
from typing import Any, Dict, List, Optional, Tuple


def _run(cmd: List[str], timeout: float = 5.0) -> Optional[str]:
    try:
        proc = subprocess.run(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            timeout=timeout,
            check=False,
        )
        if proc.returncode == 0:
            return proc.stdout.strip()
    except Exception:
        return None
    return None


def detect_cpu() -> Dict[str, Any]:
    system = platform.system()
    logical = os.cpu_count() or 1
    physical: Optional[int] = None
    model = platform.processor() or platform.machine()

    if system == "Darwin":
        out_brand = _run(["sysctl", "-n", "machdep.cpu.brand_string"])
        if out_brand:
            model = out_brand
        out_phys = _run(["sysctl", "-n", "hw.physicalcpu"])
        if out_phys and out_phys.isdigit():
            physical = int(out_phys)
    elif system == "Linux":
        try:
            with open("/proc/cpuinfo", "r", encoding="utf-8", errors="ignore") as f:
                text = f.read()
            for line in text.splitlines():
                if line.lower().startswith("model name"):
                    model = line.split(":", 1)[1].strip()
                    break
            lscpu = _run(["lscpu"])
            if lscpu:
                cores_per_socket = None
                sockets = 1
                for line in lscpu.splitlines():
                    low = line.lower()
                    if low.startswith("core(s) per socket:"):
                        val = line.split(":", 1)[1].strip()
                        if val.isdigit():
                            cores_per_socket = int(val)
                    elif low.startswith("socket(s):"):
                        val = line.split(":", 1)[1].strip()
                        if val.isdigit():
                            sockets = int(val)
                if cores_per_socket:
                    physical = cores_per_socket * sockets
        except Exception:
            pass
    elif system == "Windows":
        out = _run(["wmic", "cpu", "get", "Name,NumberOfCores", "/format:csv"])
        if out:
            lines = [ln.strip() for ln in out.splitlines() if ln.strip()]
            if len(lines) >= 2:
                parts = lines[-1].split(",")
                if len(parts) >= 3:
                    model = parts[1].strip() or model
                    if parts[2].strip().isdigit():
                        physical = int(parts[2].strip())

    return {
        "model": model,
        "arch": platform.machine(),
        "logical_cores": logical,
        "physical_cores": physical or logical,
    }


def detect_memory_gb() -> Optional[float]:
    system = platform.system()
    if system == "Darwin":
        out = _run(["sysctl", "-n", "hw.memsize"])
        if out and out.isdigit():
            return round(int(out) / (1024 ** 3), 2)
    elif system == "Linux":
        try:
            with open("/proc/meminfo", "r", encoding="utf-8", errors="ignore") as f:
                for line in f:
                    if line.startswith("MemTotal:"):
                        kb = int(line.split()[1])
                        return round(kb / (1024 ** 2), 2)
        except Exception:
            return None
    elif system == "Windows":
        out = _run(["wmic", "ComputerSystem", "get", "TotalPhysicalMemory", "/value"])
        if out:
            for line in out.splitlines():
                if line.startswith("TotalPhysicalMemory="):
                    val = line.split("=", 1)[1].strip()
                    if val.isdigit():
                        return round(int(val) / (1024 ** 3), 2)
    return None


def detect_disk_free_gb(path: str) -> float:
    usage = shutil.disk_usage(path)
    return round(usage.free / (1024 ** 3), 2)


def detect_gpus(ram_gb: Optional[float]) -> Dict[str, Any]:
    gpus: List[Dict[str, Any]] = []
    backend = "cpu"

    # 1. NVIDIA CUDA via nvidia-smi
    if shutil.which("nvidia-smi"):
        out = _run(
            [
                "nvidia-smi",
                "--query-gpu=name,memory.total",
                "--format=csv,noheader,nounits",
            ]
        )
        if out:
            for line in out.splitlines():
                parts = [p.strip() for p in line.split(",")]
                if len(parts) >= 2:
                    try:
                        vram_gb = round(float(parts[1]) / 1024.0, 2)
                    except ValueError:
                        vram_gb = 0.0
                    gpus.append({"name": parts[0], "vram_gb": vram_gb, "backend": "cuda"})
            if gpus:
                backend = "cuda"

    # 2. AMD ROCm via rocm-smi
    if not gpus and shutil.which("rocm-smi"):
        out = _run(["rocm-smi", "--showproductname", "--showmeminfo", "vram"])
        if out:
            gpus.append({"name": "AMD ROCm GPU", "vram_gb": 0.0, "backend": "rocm"})
            backend = "rocm"

    # 3. Apple Silicon MPS
    if not gpus and platform.system() == "Darwin" and platform.machine() == "arm64":
        cpu_brand = _run(["sysctl", "-n", "machdep.cpu.brand_string"]) or "Apple Silicon"
        # Unified memory shared with OS; approximate usable GPU budget ~65% of RAM
        usable_vram = round(ram_gb * 0.65, 2) if ram_gb else 0.0
        gpus.append(
            {
                "name": f"{cpu_brand} (MPS Unified Memory)",
                "vram_gb": usable_vram,
                "backend": "mps",
            }
        )
        backend = "mps"

    return {
        "backend": backend,
        "count": len(gpus),
        "devices": gpus,
        "total_vram_gb": round(sum(g["vram_gb"] for g in gpus), 2),
        "primary_name": gpus[0]["name"] if gpus else "None",
        "primary_vram_gb": gpus[0]["vram_gb"] if gpus else 0.0,
    }


def detect_toolchains() -> Dict[str, Any]:
    tools: Dict[str, Optional[str]] = {}
    for name, cmd in [
        ("python", [sys.executable, "--version"]),
        ("rustc", ["rustc", "--version"]),
        ("cargo", ["cargo", "--version"]),
        ("node", ["node", "--version"]),
        ("git", ["git", "--version"]),
    ]:
        if name == "python" or shutil.which(cmd[0]):
            tools[name] = _run(cmd)
        else:
            tools[name] = None

    # Optional PyTorch check without failing if absent
    torch_info: Dict[str, Any] = {"installed": False}
    probe_code = (
        "import json, torch; "
        "mps = hasattr(torch.backends, 'mps') and torch.backends.mps.is_available(); "
        "print(json.dumps({'version': torch.__version__, 'cuda': torch.cuda.is_available(), "
        "'mps': mps, 'cuda_devices': torch.cuda.device_count() if torch.cuda.is_available() else 0}))"
    )
    out = _run([sys.executable, "-c", probe_code], timeout=8.0)
    if out:
        try:
            parsed = json.loads(out)
            parsed["installed"] = True
            torch_info = parsed
        except json.JSONDecodeError:
            pass

    tools["pytorch"] = torch_info
    return tools


def classify_tier(
    gpu: Dict[str, Any], cpu: Dict[str, Any], ram_gb: Optional[float], disk_free_gb: float
) -> Tuple[str, str, List[str]]:
    warnings: List[str] = []
    backend = gpu["backend"]
    count = gpu["count"]
    vram = gpu["primary_vram_gb"]
    total_vram = gpu["total_vram_gb"]
    cores = cpu["logical_cores"]
    system = platform.system()

    if backend == "cuda" and (count >= 4 or (count >= 2 and total_vram >= 80)):
        tier = "T4_MULTI_GPU_CLUSTER"
        budget = "18M-100M+ params (Entity Transformer / large KataGo ResNet / distributed PPO)"
    elif backend == "cuda" and (vram >= 20 or (count >= 2 and total_vram >= 32)):
        tier = "T3_WORKSTATION_GPU"
        budget = "5M-20M params (Async Actor-Learner PPO, medium KataGo, Entity-Set Transformer)"
    elif backend in ("cuda", "rocm") and vram >= 6:
        tier = "T2_CONSUMER_GPU_OR_MPS"
        budget = "0.5M-3M params (compact MLP -> compact Entity Transformer / GNN / small KataGo)"
    elif backend == "mps":
        tier = "T2_CONSUMER_GPU_OR_MPS"
        budget = "0.3M-3M params (MPS local training, BC/Proposer + CRN-GRPO/PPO, small AlphaZero)"
        warnings.append(
            "Apple Silicon shares unified memory between CPU workers and MPS GPU; "
            "keep total RAM usage under ~70% to avoid swap thrashing and thermal throttling."
        )
    else:
        tier = "T1_CPU_ONLY"
        budget = "<50K params (GBDT <=500 trees, tiny NumPy MLP <=64-128 hidden, NNUE, or CMA-ES)"
        warnings.append(
            "No usable GPU accelerator detected. Avoid deep neural self-play; prioritize "
            "compiled search (Alpha-Beta / MCTS / Expectimax) + CMA-ES or GBDT/tiny-MLP value models."
        )

    if ram_gb is not None and ram_gb < 16:
        warnings.append(
            f"Low system RAM ({ram_gb} GB): tightly cap parallel simulation workers and replay window size."
        )
    if disk_free_gb < 50:
        warnings.append(
            f"Low free disk space ({disk_free_gb} GB): enable rolling trajectory window cleanup "
            "and avoid keeping raw self-play shards from old iterations."
        )
    if cores < 8 and tier in ("T2_CONSUMER_GPU_OR_MPS", "T3_WORKSTATION_GPU"):
        warnings.append(
            f"Only {cores} logical CPU cores available: simulation throughput may starve GPU inference "
            "unless the game engine is written in a compiled language (Rust/C++)."
        )
    if system == "Windows":
        warnings.append(
            "Windows hybrid-core CPUs can silently throttle hidden/background training processes via EcoQoS; "
            "disable power throttling or run long self-play jobs in foreground high-performance mode."
        )
    if backend == "cuda" and vram <= 10:
        warnings.append(
            f"Tight VRAM ({vram} GB): unload idle opponent checkpoints/CUDA graphs from the inference "
            "server and use gradient accumulation or chunked batches for Transformer models."
        )

    return tier, budget, warnings


def format_markdown(report: Dict[str, Any]) -> str:
    cpu = report["cpu"]
    gpu = report["gpu"]
    tools = report["toolchains"]
    torch_info = tools.get("pytorch", {})
    lines = [
        "## Hardware & Environment Probe",
        "",
        f"- **Compute Tier**: `{report['compute_tier']}`",
        f"- **Suggested Model Budget**: {report['recommended_model_budget']}",
        f"- **OS**: {report['os']} ({cpu['arch']})",
        f"- **CPU**: {cpu['model']} ({cpu['physical_cores']} physical / {cpu['logical_cores']} logical cores)",
        f"- **RAM**: {report['ram_gb']} GB" if report["ram_gb"] is not None else "- **RAM**: unknown",
        f"- **Disk Free (`{report['disk_path']}`)**: {report['disk_free_gb']} GB",
        f"- **Accelerator**: `{gpu['backend']}` — {gpu['count']} device(s), primary: {gpu['primary_name']} ({gpu['primary_vram_gb']} GB)",
        "",
        "### Toolchains",
        f"- Python: `{tools.get('python') or 'missing'}`",
        f"- Rust / Cargo: `{tools.get('rustc') or 'missing'}` / `{tools.get('cargo') or 'missing'}`",
        f"- Node.js: `{tools.get('node') or 'missing'}`",
        f"- PyTorch: `{torch_info.get('version')} (cuda={torch_info.get('cuda')}, mps={torch_info.get('mps')})`"
        if torch_info.get("installed")
        else "- PyTorch: `not installed in current Python`",
    ]
    if report["warnings"]:
        lines.append("")
        lines.append("### Operational Warnings")
        for w in report["warnings"]:
            lines.append(f"- {w}")
    return "\n".join(lines)


def probe(disk_path: str = ".") -> Dict[str, Any]:
    cpu = detect_cpu()
    ram_gb = detect_memory_gb()
    disk_free_gb = detect_disk_free_gb(disk_path)
    gpu = detect_gpus(ram_gb)
    toolchains = detect_toolchains()
    tier, budget, warnings = classify_tier(gpu, cpu, ram_gb, disk_free_gb)

    return {
        "os": f"{platform.system()} {platform.release()}",
        "cpu": cpu,
        "ram_gb": ram_gb,
        "disk_path": os.path.abspath(disk_path),
        "disk_free_gb": disk_free_gb,
        "gpu": gpu,
        "toolchains": toolchains,
        "compute_tier": tier,
        "recommended_model_budget": budget,
        "warnings": warnings,
    }


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Probe local hardware and classify board game AI compute tier."
    )
    parser.add_argument(
        "--format",
        choices=["markdown", "json"],
        default="markdown",
        help="Output format (default: markdown).",
    )
    parser.add_argument(
        "--disk-path",
        default=".",
        help="Path used to measure available disk space (default: current directory).",
    )
    parser.add_argument("--out", help="Optional path to write the output file.")
    args = parser.parse_args()

    report = probe(args.disk_path)
    rendered = (
        json.dumps(report, indent=2) if args.format == "json" else format_markdown(report)
    )
    if args.out:
        with open(args.out, "w", encoding="utf-8") as f:
            f.write(rendered + "\n")
    else:
        print(rendered)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
