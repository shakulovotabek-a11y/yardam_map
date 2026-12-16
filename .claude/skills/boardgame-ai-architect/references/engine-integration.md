# Game Engine Integration Patterns & Fidelity Gates

The single most expensive mistake in board game AI engineering is building a fast training loop on top of a **slightly wrong** simulator. In complex games, 99% of training wall-clock time is spent inside simulation/self-play, yet even a 1–5% rule mismatch creates 10–20+ VP drift that swamps genuine +3–5 VP policy improvements.

---

## 1. Integration Pattern Comparison

| Pattern | Rule Fidelity | Throughput | Engineering Cost | Best For | Verdict |
|---|---|---|---|---|---|
| **A. Authoritative Headless Reuse** | **100%** (single source of truth) | Medium–Very High (depends on host language) | **Lowest** (auto-tracks rule updates) | Projects with an existing clean headless server/library engine (Rust, C++, or decoupled TS/Python) | **Primary Choice** |
| **B. Dual-Language Parity Pair** (Authoritative Script Reference + Compiled Rust/C++ Fast Core) | **99.99%+** (enforced by byte/command parity tests) | **Very High** (5×–50× faster than JS/Python; compiles to WASM) | Medium–High (maintain parity test suite) | Existing TS/Python authoritative engine that hits CPU bottleneck during large-scale self-play or MCTS | **Gold Standard for Scale** |
| **C. Presentation-Stripped Authoritative Host** | **100%** (runs the official compiled game logic directly) | Medium–High (scaled via multi-process workers) | Medium (binary patching / IPC bridge / patch maintenance) | Closed-source commercial single-player or card games (e.g., managed .NET/JVM assemblies) with hundreds of intricate interactions | **Best for Closed Complex Games** |
| **D. Declarative Orthogonal IR + Compiled Kernel** | High **only if** backed by automated scenario & replay regression gates | **Very High** (zero-closure cloneable pure data state) | High upfront; lowest long-term patch cost for 500+ cards | Collectible/trading card games and auto-battlers with massive rotating card pools; LLM coding agents can accelerate card-script generation under strict test gates | **Mandatory for Massive Card Pools** |
| **E. Unverified Approximate Rewrite** | **Poor** (diverges sharply on strong-policy edge states) | High (fast garbage) | Medium upfront; catastrophic debugging cost later | Disposable 1-day toy prototype only | **Avoid for Serious Training** |
| **F. UI Automation / Browser Plugin / Vision Scraper** | 100% | **Unusable for RL** (~0.5–3 sec/move + rate limits + DOM fragility) | High maintenance | **Online inference advisor overlays & human replay collection ONLY** | **Hard No for Training; OK for Deployment/Data** |

---

## 2. Mandatory Engine Contract for AI Training

Whichever pattern (A–D) you select, the headless engine interface must expose six clean primitives—**strictly decoupled from neural networks, encoders, and RL algorithms**:

1. **Deterministic Seeded Execution (`reset(seed, config)`)**:
   - Fixed seed + fixed action sequence MUST produce bit-identical state transitions across runs and threads.
   - Enables paired A/B evaluation, exact bug replays, and cross-runtime parity verification.
2. **Unified Legal Candidate Enumeration (`legal_actions(state)`)**:
   - Covers main actions, free/bonus actions, and **every nested mid-resolution prompt** (discard, target selection, choose-one, resource payment).
   - Never split main actions into neural policy and sub-prompts into separate uncoordinated heuristics unless intentionally scoped—mismatched prompt policies between search and live play cause silent strength collapse.
3. **Zero-Closure Pure-Data State & Mid-Resolution `clone()` / `fork()`**:
   - Essential for MCTS, lookahead search, and counterfactual action evaluation—including mid-turn pending prompt stacks (`continuations`).
4. **Viewer-Safe Projection & Determinization (`public_view(seat)`, `determinize(seat, rng_seed)`)**:
   - `public_view` strips all opponent private hands, hidden deck orders, and future RNG draws (e.g., emit draw pile as an unordered multiset/sorted by card ID).
   - `determinize` resamples hidden zones consistent with public facts and viewer memory without mutating visible state.
5. **Batched Vectorized Stepping (GIL-Free / Process-Batched)**:
   - For compiled cores (Rust/C++), expose a thin PyO3 / nanobind / CFFI batch API that releases the Python GIL.
   - For Node/C# hosts, run batched persistent stdio/socket binary or compact JSONL protocols with `auto_reset=true` to amortize IPC overhead.
6. **Version & Feature Layout Fingerprinting**:
   - Embed a SHA-256 fingerprint of rules version + card catalog + observation/action schema in every exported replay, dataset, and model checkpoint. Reject mismatched model/runtime pairs immediately.

---

## 3. Parity Verification Gate (Non-Negotiable Before Training)

If you port an engine to Rust/C++ (Pattern B) or build a declarative/custom simulator (Pattern D), pass **all three** parity checks before launching large-scale runs:

1. **Rulebook & Scenario Regression Suite**: Deterministic unit/scenario fixtures covering every tricky interaction, continuous rule layer, tie-breaker, and endgame trigger.
2. **Random + Strong-Policy Differential Fuzzing**:
   - Compare legal action sets and post-step state hashes across **5,000–10,000+ random states**.
   - **Critical caveat**: Agreement on random play *overstates* agreement on expert play. Once an initial policy reaches mid-strength, re-run differential parity checks on **strong-policy trajectories** (where rare combos and endgame edge cases cluster).
3. **Real-Game Replay Verification**:
   - Replay external/production human games step-by-step through the headless engine and verify >=99.9% exact state and terminal score parity (audit every discrepancy to confirm whether it is a genuine bug or an innocuous ordering difference).

---

## 4. When to Port from Script (TS/Python) to Compiled (Rust/C++)

- **Stay in TS/Python initially** when:
  - You already have a tested authoritative TS/Python engine, AND
  - You are validating pipeline wiring, observation encoding, cold-start BC, or small-scale PPO (<10M decisions) where GPU training or IPC dominates.
- **Port the hot loop to Rust/C++ early** when:
  - Profiling shows GPU utilization <50% during self-play and CPU time is spread across GC, move generation, state cloning, and search (typical of MCTS / AlphaZero / KataGo), OR
  - You plan >50M–1B decisions or want zero-server browser deployment via **Rust → WASM SIMD**.
- **Keep the original TS/Python engine as the frozen oracle** for continuous byte-level parity tests whenever rules or features change.
