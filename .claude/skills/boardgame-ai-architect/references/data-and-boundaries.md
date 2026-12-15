# Data Governance & Strict Information Boundaries

When human replays exist—or when a game contains hidden information—sloppy data pipelines and accidental information leakage create **phantom offline accuracy that collapses in live play**. Audit these rules during Skill 1 before writing encoders or dataloaders.

---

## 1. Human Replay Governance Checklist

If you plan to use human replays for supervised pretraining (BC), action-proposer fitting, value regression, or opponent calibration:

1. **Authoritative Re-Simulation Admission Gate**:
   - Never train directly on raw UI logs or unverified scrape dumps.
   - Replay every game through the authoritative headless engine; verify exact legal-action membership, state transitions, and final score parity. Reject or quarantine aborted/incomplete games from terminal-value supervision.
2. **Undo / Rollback Filtering**:
   - Online platforms frequently allow players to undo moves before hidden information is revealed. Strip undone events from the canonical action stream before extracting `(state, chosen_action)` pairs.
3. **Whole-Game & Seed-Group Train/Validation Splits**:
   - **Never split randomly by decision step** (adjacent turns from the same game leak board state and final outcome across train and validation).
   - Split strictly by **whole game ID** (e.g., `game_id % 10 == 0` or stratified hash).
   - For daily challenges or repeated-seed modes, **group all games sharing the same setup/seed into the same split**.
4. **Cohort Tagging & Selection Bias**:
   - Tag every replay by source (`human_ranked`, `human_casual`, `vs_bot`, `daily_challenge`, `solo_automa`) and player count.
   - Do not mix incompatible player counts into a fixed-seat state encoder without explicit seat padding/masking or player-count conditioning.
   - Recognize sample-size reality: ~100–200 human games are enough for a lightweight action proposer or coarse warm-start, **not** enough to train a deep end-to-end policy without heavy overfitting or distribution shift.
5. **External Holdout Test Set**:
   - Reserve a clean, untouched set of real human game positions purely for **out-of-distribution evaluation**. Self-play models frequently grow overconfident on board states humans reach that self-play rarely visits.

---

## 2. Strict Policy Information Boundary

For every game with imperfect information, enforce a hard architectural wall between **Policy Inputs** and **Hidden Ground Truth**:

- **Allowed in Policy / Live Evaluation / Search**:
  - Public board state, public discard piles, visible market offers, scores, and acting player's own private hand/goals.
  - Public-history memory (e.g., what cards opponents visibly drafted or revealed) and known probability distributions of stochastic state machines (e.g., public enemy move patterns).
  - Unordered contents of own draw pile (emit **sorted by canonical card ID**, never in actual shuffled draw order).
  - **Deterministic consequences of public information** precomputed by the engine (exact damage/cost arithmetic, reachability, immediate settlement preview, survival check)—neural nets are weak at exact arithmetic, and precomputing public consequences is completely fair.
- **Strictly Forbidden in Policy / Live Evaluation / Search**:
  - RNG seeds, table IDs, or game IDs.
  - True draw-pile order, unrevealed future decks/encounters/offers, or opponents' unseen private hands.
  - Reading the true seed during test-time search (seeded oracle analysis may be used *only* for offline ceiling diagnostics, never for policy targets or distillation).

### Automated Leakage Unit Test (Mandatory)

Add a unit test that runs on every CI build and training batch:
1. Take a valid batch with both public observations and (if used) privileged critic observations.
2. Zero out or randomize all privileged/hidden inputs (and perturb hidden opponent hands / deck order in the engine).
3. Assert that **policy logits are bit-identical** (max abs diff `== 0.0`).

---

## 3. Asymmetric Critic (CTDE: Centralized Training, Decentralized Execution)

While the **policy** must remain strictly viewer-safe, the **training-time value network (Critic)** can legally read privileged hidden state (true draw order, opponent hands, upcoming decks) during RL training:

- **Benefit**: Drastically reduces variance in GAE / advantage estimation and speeds up credit assignment in high-hidden-info games.
- **Rule**: Keep the privileged critic strictly in a separate training-only module (`PrivCritic`) that is **never exported** to inference/WASM bundles and **never queried** by test-time search.
- **When to include a public value head too**: If you use MCTS / lookahead at test time, train a **public-view value head** alongside (or distilled from) the training critic so inference-time search remains 100% viewer-safe.
