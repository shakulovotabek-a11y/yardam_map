# Cross-Game Engineering Invariants

These nine hard-won invariants apply across almost every board and card game AI project. Treat them as default constraints unless strong empirical evidence in your specific game proves otherwise.

---

## 1. Fidelity Beats Speed—Always
A simulator that is 30× faster with 98% agreement on random states will still fail on expert states, where rare card synergies, continuous rule layers, and endgame edge cases concentrate. Even 5% per-turn rule drift compounds into 15–20+ points of score error, completely drowning out genuine +3–5 point strategy improvements.
- **Rule**: Establish an authoritative oracle first. Verify byte/command parity on random states AND re-verify on strong-policy trajectories once an early agent learns to play well.

## 2. Speed Beats Cleverness (Once Fidelity Is Secured)
After correctness is locked, raw self-play / rollout throughput (games/min or decisions/sec) is almost always the #1 driver of strength—often outperforming a dozen sophisticated RL tweaks combined.
- **Rule**: Put neural inference on batched GPU from Day 1. Profile where wall-clock time goes (`simulation` vs `encoding` vs `IPC/GIL` vs `GPU`). Move hot simulation loops to Rust/C++ as soon as CPU becomes the bottleneck.

## 3. Do Not Mistake Slow Wall-Clock Progress for a True Plateau
Progress plotted per-iteration naturally shows diminishing returns. Slow engines fool teams into concluding "the method has plateaued" and chasing complex league/shaping hacks when the same simple recipe simply needed 5×–10× more iterations.
- **Rule**: Accelerate throughput first; diagnose representation bottlenecks second; add algorithmic complexity last.

## 4. Pipeline First (Small MLP), Structured Architecture Second
Graph Neural Networks and Entity Transformers reliably outperform flat MLPs on maps, cards, and variable sets—often with **1/3 the parameters**. However, starting Day 1 with a heavy Transformer slows debugging loops by 2× while features and action schemas are still volatile.
- **Rule**: Stand up M0–M2 with a fast small MLP or lightweight proposer. Once the pipeline is clean and a Value-Headroom Diagnostic confirms the backbone is saturated, train the Entity Transformer / GNN from scratch on the rich trajectory buffer the MLP already accumulated.

## 5. Make Every Live Extension Output-Preserving
When adding new observation channels, candidate features, or wider layers to an existing model, **zero-initialize the newly added input weights (or residual output projections)** so the extended network starts with the exact same policy/value outputs as its parent. This lets you iterate dozens of times without throwing away weeks of training. Always create a fresh optimizer state when modifying architecture.

## 6. Reward Shaping Is a Loan That Must Be Repaid
Hand-crafted intermediate rewards (e.g., points per resource, card-tier heuristics) accelerate early exploration, but human-estimated weights are routinely 2×–6× miscalibrated and incentivize reward hacking later. Learned heuristic shaping heads often encode correlation rather than causation and destabilize training.
- **Rule**: Prefer pure terminal utility (win / placement / score margin). If shaping is needed for cold start, anneal it cleanly to zero before final convergence.
- **Multi-player caveat**: Pure win-probability utility in 3–4P games can cause losing seats to play randomly once win probability nears 0. Adding a small, calibrated **relative score-margin term** (comparing against both the leader and the table mean) prevents "giving up" and reduces unintended opponent-feeding.

## 7. Prevent Value-Head Memorization and Long-Horizon Staleness
- **In MCTS / AlphaZero**: If you record too few positions per game (or only high-sim turns), every recorded position in a game shares the same terminal outcome and the value head memorizes game identities instead of generalizing. **Fix**: Use **Playout Cap Randomization** (record fast-search turns as **value-only** samples—4× more diverse value targets at minimal compute cost).
- **In Async Long-Horizon PPO**: If actors wait until a 500–800 step episode finishes before sending data, staleness filters silently drop the beginning of every long run (early game never trains!). **Fix**: Use **segmented submission** (cut every ~64 steps with value bootstrapping) + bounded backpressure queues, and inspect **per-phase intake rates**, not just aggregate drop rates.

## 8. Keep Core Code Clean—Delete Failed Experiments
Many famous paper tricks (e.g., Gumbel targets in 4P noisy games, PFSP leagues, exploiter agents, policy target pruning, EMA, opponent-policy auxiliary heads, wide MLPs) frequently yield zero or negative gain in specific board games while adding 20–50% runtime overhead.
- **Rule**: Test one change at a time under statistically powered paired evaluation. If an idea fails to clear the significance threshold, **remove its code from the main loop** (archive as a git branch/patch) rather than leaving disabled dead switches behind.

## 9. Offline Loss Does Not Equal Playing Strength
Two architectures with near-identical offline validation cross-entropy and value MSE can differ by +10 pp win-rate in head-to-head play, and single-seed offline runs have natural seed variance that masks small changes.
- **Rule**: Use offline metrics strictly for fast negative filtering (minutes); **all promotion decisions must come from paired head-to-head gameplay benchmarks** (plus external holdout checks against real human/bot play).
