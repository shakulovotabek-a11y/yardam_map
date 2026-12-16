# Archetype: KataGo & AlphaZero Paradigm (Spatial T1, Gumbel AZ & Multi-Seat IS-MCTS)

**Applies to**:
1. **Direct KataGo-Class Pipeline**: 2-player, zero-sum, spatial/grid perfect-information games with large branching factors and territorial/global scoring (e.g., Go, Hex, Amazons, Havannah, large-board abstracts).
2. **Transferable KataGo + AlphaZero Recipe**: Modern 2–4 player board games (T2A–T4A) using neural-guided MCTS or IS-MCTS.

---

## 1. Why Choose KataGo Over Vanilla AlphaZero

Vanilla AlphaZero learns *only* from sparse binary win/loss outcomes (+1/-1) and spends full MCTS simulation budgets on every single move. **KataGo** solves both inefficiencies, routinely achieving **5×–20× faster convergence** on identical hardware:

| KataGo Innovation | Mechanism | Transferability Beyond Go |
|---|---|---|
| **Playout Cap Randomization (PCR)** | Run full search (e.g., 200–600 sims) on ~25% of turns (record **policy + value**) and fast search (e.g., 50 sims) on ~75% of turns (record **value only**, or skip policy loss). | **Universal (Must-Have)**: Eliminates value-head memorization and multiplies value training coverage 3×–4× in *every* MCTS board game. |
| **Auxiliary Score / Margin & Ownership Heads** | Predict continuous expected score margin, full score distribution (e.g., binned/HL-Gauss), and per-cell territory/ownership alongside win/loss probability. | **High**: Even in non-grid Eurogames, predicting per-seat score margin / VP breakdown stabilizes the backbone and prevents losing agents from throwing games. |
| **Global Pooling Layers** | Pool spatial feature maps (`mean`, `max`, `mean*(sqrt(area)-c)`) and project back as channel biases inside residual blocks. | **High for spatial boards**: Lets local CNN filters reason about global counts (score lead, remaining turns, shared pools, passes). |
| **Forced Playouts & Policy Target Pruning** | Force minimum visits on high-prior root moves during self-play to ensure exploration, then prune forced visits out of the policy training target. | **Conditional**: Strong in 2P deterministic trees; **ablate before keeping** in noisy 3–4P hidden-info games where it is often neutral. |
| **Variable Rule / Board-Size / Komi Conditioning** | Train one network across varied board sizes, starting handicaps, or scoring offsets. | **Medium**: Great for scalable grid games and curriculum warm-starts (e.g., train smaller board first -> transfer to full board). |

---

## 2. Direct KataGo-Class Architecture & Loop (Spatial 2P Games)

1. **Engine**: Compiled Rust/C++ with fast legal-move masks, superko/cycle detection, and batched GPU evaluation server (CUDA Graphs / TensorRT / ONNX).
2. **Network**:
   - **T2 Consumer GPU**: Compact ResNet + Global Pooling (`b6c96` to `b10c128`, ~0.8M–2.5M params).
   - **T3–T4 GPU**: Nested-Bottleneck ResNet + Global Pooling (`b18c384`+, 10M–40M+ params).
   - **Heads**: Policy logits (over board + pass), Win/Draw/Loss value head, Score-mean + Score-std / distributional head, optional per-cell ownership auxiliary head.
3. **Training Loop**:
   - **No Promotion Gate**: Always generate self-play with the latest network (eliminates 30–40% wasted gating time); optionally mix 20–30% recent historical checkpoints if cyclical forgetting appears.
   - **Sliding Window Buffer**: Keep recent ~10–25 iterations (or KataGo-style sublinear growing window `N^0.75`) and train 1–2 epochs per iteration with AdamW / SGD + cosine/OneCycle LR.
   - **Value Target Blend**: `0.5 * terminal_outcome + 0.5 * root_search_value` (or TD-lambda blend) lowers gradient variance substantially.

---

## 3. Gumbel AlphaZero Variant (Low-Simulation Regimes)

When your simulation budget per move during self-play must stay very small (e.g., **8 to 32 simulations per move** due to slow rules or tight GPU limits):
- Standard PUCT visit counts become noisy and stop guaranteeing policy improvement.
- **Gumbel AlphaZero** uses **Gumbel-Top-k + Sequential Halving** at the root and constructs completed Q-value policy targets (`softmax(logits + sigma(completed_Q))`), guaranteeing monotonic policy improvement even at tiny simulation budgets.
- **Multi-player warning**: In 3–4P non-zero-sum games, standard min-max Q-rescaling inside Gumbel targets can become overly sharp—benchmark directly against tuned PUCT (`c = 0.5–1.0`) before committing.

---

## 4. Adapting AlphaZero / KataGo to Multi-Player Imperfect-Info Board Games

When moving from 2P perfect-info to 3–4P hidden-info board games:
1. **Information-Set MCTS (IS-MCTS) + Determinization**: Resample hidden hands/decks per simulation (or run root-level ensemble determinization) while aggregating statistics over legal moves in the acting player's information set.
2. **Multi-Seat Value Vector**: Output an `N`-dimensional vector (e.g., `softmax` over win-shares for all `N` seats + per-seat normalized score margins). At every tree node, backpropagate and select using **the acting seat's own index**—never apply 2P sign-flipping!
3. **Composite Search Utility**:
   - `U_seat = win_share[seat] + alpha * normalized_score_margin[seat]` (typical `alpha = 0.2–0.35`).
   - Prevents agents who think their win probability dropped near zero from making erratic, kingmaking moves.
4. **PUCT Exploration Tuning**: Sweep `c_puct` early (e.g., `0.25, 0.5, 0.8, 1.25`); in multi-player games with moderate branching, `c_puct ~ 0.5` frequently beats the classic `1.25`.
5. **Root Diversity**: Sample moves proportionally to visit counts (temperature `T=1`) during opening turns + Dirichlet root noise, then switch to greedy (`T->0`) in mid/late game.
