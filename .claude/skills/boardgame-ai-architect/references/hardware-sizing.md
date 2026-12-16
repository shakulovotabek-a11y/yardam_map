# Hardware Sizing, Compute Tiers & Operational Budgeting

Always ground the training plan in the user's actual machine (measured via `scripts/probe_hardware.py`) or confirmed cloud budget. Unmatched ambitions (e.g., launching a 20M-parameter zero-data Transformer on an 8 GB GPU or CPU laptop) waste weeks without converging.

---

## 1. Compute Tier Classification

| Tier | Typical Hardware | Practical Strengths | Hard Ceilings | Recommended Methodologies |
|---|---|---|---|---|
| **T1: CPU-Only** | Laptop or desktop without usable CUDA/ROCm/MPS acceleration (4–16 CPU cores, 8–32 GB RAM) | Fast compiled tree search, bitboards, GBDT/sklearn, tiny NumPy MLPs, CMA-ES parameter tuning | No practical deep neural self-play (>500K params) or large-batch PPO | • T0–T1: Alpha-Beta + heuristics / small NNUE<br>• T2A: MCTS/Expectimax + CMA-ES<br>• T4A: Strong domain lookahead + **GBDT / tiny MLP (<=64 hidden)** trained on verified replays/counterfactuals |
| **T2: Consumer GPU or Apple Silicon MPS** | 1× NVIDIA 8–16 GB VRAM (e.g., RTX 3060/4060 Ti/4070) OR Apple M1–M4 (16–64 GB unified memory), 8–24 CPU threads | High-value hobbyist & indie-competitive sweet spot; batched GPU inference + Rust self-play; local MPS prototyping | VRAM 8–12 GB limits large Transformer batches/widths; 32 GB RAM caps replay buffer window & worker count | • T1–T2: KataGo / Gumbel AZ / Maskable PPO<br>• T4A (no data): Rust engine + GPU batched inference + MLP→Entity Transformer (`<=1–3M` params) + IS-MCTS + Playout Cap<br>• T4A (with replays): BC/Proposer + Same-Seed CRN-GRPO / PPO |
| **T3: Workstation GPU** | 1× RTX 3090/4090/5090 (24–32 GB VRAM) or single A6000/L40S + 16–64 CPU cores, 64–128 GB RAM | Asynchronous Actor-Learner PPO at 5k–15k decisions/sec; KataGo/AZ up to 10M–20M params; 1B+ decisions in 1–2 weeks | Single-machine CPU count often becomes the simulation bottleneck before the 4090 saturates | • T1–T4B: Full Async PPO + Entity-Set Transformer (`5M–20M` params) + CTDE + Ensemble Distillation + Test-Time Search<br>• Heavy KataGo / Gumbel AZ |
| **T4: Multi-GPU Server / Cluster** | 4–8× A100/H100/H200 + 64–256+ CPU cores | Full-content 18M–100M+ Entity Transformers, billion-step curricula, rapid parallel ablations & multi-agent leagues | Engineering/experiment discipline & opponent-distribution drift—not FLOPs—become the main failure mode | • T4B at full scale: Massive-content TCGs & 8P auto-battlers with Reality-Calibrated Opponent Libraries & multi-stage KL-anchored PPO |

---

## 2. Day-1 Architecture Rules for Throughput

1. **Batch GPU Inference from Day 1 (T2–T4)**:
   - Never run neural network forward passes individually on CPU inside each self-play worker thread while the GPU sits idle except during the final 1% training step.
   - Build a central batched inference server (PyTorch + CUDA Graphs on NVIDIA, or shared batched evaluator on MPS) serving `N` concurrent compiled simulation workers.
2. **Profile Before Optimizing**:
   - Measure **GPU utilization (%)**, **decisions/sec (or games/min)**, and **time split** (`simulation` vs `encoding` vs `IPC/GIL` vs `GPU forward` vs `learner backward`).
   - If GPU utilization is <40%, the bottleneck is almost always CPU rules/encoding or Python GIL/IPC overhead—NOT GPU compute. Tweaking fp16/TF32 or adding extra inference processes rarely moves the needle until CPU simulation is accelerated.
3. **Network Parameter Ceilings by Tier**:
   - **T1 (CPU)**: Linear / GBDT (<=500 trees, depth 4) / 1-hidden-layer MLP (48–128 units, <50K params).
   - **T2 (8–12 GB GPU / MPS)**: Start with `256–512` wide residual MLP (0.5M–3M params); upgrade to compact Entity Transformer / GNN (`d=128–256, 4L`, **~0.8M–3M params**). Note that compact structured models often beat 3× larger flat MLPs while fitting 8 GB VRAM.
   - **T3 (24 GB+ GPU)**: Entity-Set Transformer `d=256, 6L` (~5M–20M params) or medium KataGo ResNet (`b10c128`–`b18c384`).
   - **T4 (Multi-GPU)**: `d=384+, 8L+` (18M–100M+ params).

---

## 3. Resource & Long-Run Operational Budgeting

When planning multi-day or multi-week local runs, enforce these guardrails upfront:

- **Disk Growth Budget**:
  - Estimate `bytes_per_iteration × planned_iterations`. Self-play at ~400 MB/iteration accumulates ~400–700 GB over a month.
  - Keep a rolling training window (e.g., last 10–20 iterations of raw trajectories), retain only milestone checkpoints + evaluation logs, and **never place training data inside cloud-sync folders** (Dropbox/OneDrive/iCloud).
- **VRAM & RAM Hygiene**:
  - **Unload idle models** from the inference server (e.g., after 5–30 seconds unused) along with cached CUDA graphs; retaining every historical opponent in VRAM silently leaks memory and slows throughput by 3×–4×.
  - Cap pinned host memory allocations well below physical RAM (avoid locking >25% of system RAM).
- **OS Power & Process Pitfalls**:
  - **Windows (hybrid P/E-core CPUs)**: Hidden/background-launched processes get silently downgraded to `EcoQoS` power throttling (-25% to -35% throughput). Disable power throttling explicitly (`SetProcessInformation`) or run in foreground high-performance mode.
  - **macOS (Apple Silicon laptops)**: Sustained MPS + multi-core Rust workloads cause thermal throttling and unified memory contention; leave 25–30% RAM headroom and monitor swap pressure.
  - **Process Lifecycle & Resumability**: Detached long runs must survive terminal/session teardown and unexpected OS reboots. Write atomic completion markers per stage/iteration so every pipeline step is idempotently resumable; dry-run process-management scripts before live use so duplicate training jobs cannot silently compete for CPU/GPU.
