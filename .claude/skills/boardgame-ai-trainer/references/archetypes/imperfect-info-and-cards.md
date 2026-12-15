# Archetype: Imperfect-Information Equilibrium & Combinatorial Card Games (T3A & T3B)

**Applies to**:
- **T3A (Bluffing / Mixed-Strategy Equilibrium)**: Poker variants, Liar's Dice, Coup, bidding/bluffing games where deception and unexploitability are central.
- **T3A-Coop (Cooperative Theory-of-Mind)**: Hanabi and communication-constrained cooperative card games.
- **T3B (Combinatorial Card Play / Multi-Player Trick & Shedding Games)**: Climbing/shedding card games, Mahjong, Bridge, Spades, Hearts, UNO-like games.

---

## 1. T3A: Bluffing-Critical Games — Why Naive PIMC Fails

In games where opponents infer your private hand from your actions (and you intentionally bluff/slow-play), **determinized MCTS (PIMC) has two fatal theoretical flaws**:
1. **Strategy Fusion**: Solving each determinized world separately assumes you can take different actions depending on hidden cards you *do not actually know*, producing incoherent mixed strategies.
2. **Non-Locality**: The optimal strategy in one subgame depends on the probability of reaching *other* subgames you never enter in a single sampled world.

### Proven T3A Recipes
- **Small-to-Medium Infoset Trees** (Leduc/Kuhn Poker, Liar's Dice, Coup):
  - Use **External-Sampling / Outcome-Sampling MCCFR** (or **CFR+ / Discounted CFR**) in C++/Rust (or OpenSpiel). Converges cleanly to approximate Nash equilibrium on CPU.
- **Large Imperfect-Info Action Spaces** (No-Limit Poker, multi-round betting):
  - Use **DeepCFR** (neural networks approximate cumulative regrets and average strategy over information sets, eliminating tabular abstraction) OR **NFSP / PSRO** (Neural Fictitious Self-Play / Policy-Space Response Oracles).
- **Ceiling Paradigm (Search + Equilibrium)**:
  - **ReBeL (Recursive Belief-based Learning)**: Formulate the game over **Public Belief States (PBS)**—combining public history with probability distributions over private hands—then run RL value iteration + depth-limited subgame resolving at test time.
- **Evaluation Metric**: Measure **Exploitability** (exact Best-Response gap on small games, or Local Best-Response / RL exploiter win-rate on large games), not just self-play win-rate!

---

## 2. T3A-Coop: Pure Cooperative Hidden-Info Games (e.g., Hanabi)

Standard self-play in cooperative games invents brittle, arbitrary "secret codes" that score high in self-play but **collapse to near-zero when paired with human players or independent bots** (zero-shot cross-play failure).
- **Recipe**:
  1. Use **Other-Play** (apply domain symmetry permutations during training to break arbitrary symmetry conventions) or **Off-Belief Learning (OBL)** (compute values assuming past actions were taken by a grounded non-arbitrary policy, iterating belief levels `k=0, 1, 2...`).
  2. Add **Test-Time Public Belief Search (SPARTA-style)**: Perform 1-ply lookahead over exact/particle-filtered belief states conditioned on the partner's known blueprint policy.
- **Evaluation**: Always evaluate both **self-play score** and **cross-play / ad-hoc human-proxy score**.

---

## 3. T3B: Combinatorial Card Play & Multi-Player Card Games

When legal actions are dynamic **subsets/combinations of cards** (e.g., singles, pairs, bombs, straights in shedding games) or long tile-discard sequences (Mahjong):

### Path A: No Human Data + Combinatorial Action Explosion -> Deep Monte-Carlo (DMC)
- **Why bypass MCTS**: Enumerating & expanding thousands of dynamic card combos inside a tree search is slow and noisy under hidden opponent hands.
- **DMC Architecture**:
  - Instead of a fixed output layer over all possible card combinations, feed **both `(state_encoding, candidate_action_encoding)` into a Q-network** that outputs a scalar expected return `Q(s, a)` for each legal candidate in parallel!
  - Train with **pure Monte-Carlo terminal returns** (no biased bootstrapping) using parallel CPU actor processes feeding a central GPU learner with experience buffers and `epsilon`-greedy exploration.
  - Naturally scales to 1–4 GPUs and reaches expert/superhuman play in days with remarkably simple code.

### Path B: Abundant Verified Human Replay Corpus (e.g., Mahjong, Bridge) -> SL + Oracle + RL
1. **Stage 1 — Supervised Pretraining (SL / BC)**:
   - Train a deep ResNet / Transformer card encoder on tens of thousands of high-rank human replays (strict whole-game split). This immediately bootstraps solid tile efficiency / card play and avoids cold-start traps.
2. **Stage 2 — Privileged / Oracle Guiding (CTDE / Oracle Coach)**:
   - During RL fine-tuning, let the critic (or a progressively annealed oracle teacher feature) observe hidden opponent hands/walls to dramatically cut variance, then strip or anneal privileged inputs to zero for the deployed policy.
3. **Stage 3 — KL-Anchored PPO / Policy Gradient Fine-Tuning**:
   - Fine-tune with terminal match/rank payoff (accounting for nonlinear tournament/placement rules) anchored with a mild KL penalty toward the SL model to prevent degenerate drift.
4. **Optional Test-Time Belief Search**: On critical high-stakes decisions (e.g., late-game push/fold or defensive discard), run lightweight Monte-Carlo rollouts over belief-weighted opponent hands.
