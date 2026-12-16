# PopPop — Handoff Doc

_Dated 2026-12-15 (codebase at HEAD `5b32152`). Written for the next agent/engineer picking this up._
_Scope of this audit: full read of server runtime/brain/DB/federation/auth/deployment + client scene/UI,_
_tests/typecheck/build run, plus a live mock-brain probe server. Line references are to HEAD._

## TL;DR

PopPop is a 52.7k-LOC TypeScript monorepo (Fastify 5 + `node:sqlite` + React 19 + Three.js) where an
LLM creature lives in a low-poly 3D clearing on its own schedule. The core loop (wake → validated JSON plan →
3D simulation → memory/beliefs/journal) is sound and well-tested. The project is **two days old by git history**
(48 commits, 2026-12-14/15) and has absorbed milestones (villages, generations, other skies, dreams,
multiplayer wisps) faster than consolidation. Biggest risks now are not architecture — they're a verified
broken feature (photo offerings), an untested upgrade path, one federation trust gap, and the eyes sidecar
as a scaling ceiling. Graphics are charming-flat (procedural everywhere, one shader in the whole client);
the cheapest large wins are animation life (head tracking, wing/leg motion, blob shadows) and one
environment-map pass. Fun-wise, the missing layer is **feedback latency and return hooks**, not more content.

---

## 0. Verified baseline (re-run before changing anything)

```bash
pnpm typecheck   # ✅ passes (strict-ish; zero `any`/`@ts escapes in src/)
pnpm test        # ✅ 228 tests / 49 files pass, ~1.6s
pnpm build       # ✅ builds; single JS chunk 1.21 MB (330 KB gzip), 8 font files ~440 KB
```

- CI (`.github/workflows/ci.yml`) runs exactly typecheck+test+build on Node 24 / pnpm 11.18.
- No linter/formatter configured — `tsc` + tests are the only gates.
- Mock-brain probe (`BRAIN_MODE=mock pnpm start`, throwaway `DATA_DIR`) boots, runs genesis, serves `/api/world`.
  **Gotcha found by probe:** bare-metal (non-Docker) gaze fails silently — `eyes could not start a browser:
  Executable doesn't exist … run pnpm exec playwright install` (`src/server/gaze.ts` catches and returns null;
  the creature just wakes up blind forever with no UI signal).
- ⚠️ Do not trust a green local run until §5 dupes are resolved — local tree currently contains sync-conflict copies.

## 1. Architecture in one page

```
Browser (React + Three.js, src/client)
  REST /api/…  +  WebSocket /ws (snapshot, act, thought, position, visitors)
      │
Fastify (src/server/server.ts, 52 routes)
  └─ ClearingManager (clearing-manager.ts) — one Runtime per clearing, in-process
       ├─ Runtime (runtime.ts, 2,522 lines) — wake/reflection loop, commit, bench, social glue
       │    ├─ runners/: atelier · research · proposal · gaze (extracted, share RunnerDeps)
       │    ├─ brain/: prompts (757 lines) + context assembly (~15 subsystems) + Zod schema (539)
       │    ├─ sim.ts — deterministic plan resolution + 250ms tick (lazy 5s poll for non-flagship)
       │    └─ SQLite per clearing (db.ts: 62 tables, 44 migrations) + one hub.db (users/clearings/federation)
       ├─ eyes sidecar (eyes-worker.ts, separate container, keyless Chromium) — screenshots for vision wakes
       └─ sandbox worker (sandbox-worker.ts, read-only/no-network container) — tests creature core proposals
```

Key invariants worth preserving:

- **Model output is data, never code.** Wake responses are Zod-validated, clamped, repair-retried once,
  then fallen back to a local quiet plan (`brain/live.ts`, `brain/fallback.ts`). Atelier web creations render
  in a sandboxed iframe *and* behind a `sandbox` CSP directive with `connect-src 'none'`
  (`server.ts:594-597`). Paintings interpolate only validated hex/enums/numbers into SVG (`painting.ts:302`).
- **Everything a visitor or the model writes is untrusted text** — escaped on render, length-capped,
  fed to the model inside labelled blocks. Research/web content likewise (`research.ts` source-reads are
  path-fenced to `src/ docs/ README.md`).
- **Budget guard is enforced on every spend path** (wake/reflection/bench/visit/atelier/proposal/research-estimate),
  not just wakes. Mock brain makes the whole loop deterministic for tests (`tests/helpers.ts: makeRuntime`).
- **Core proposals are never auto-applied.** Sandbox deletes the job file before running untrusted code and
  sweeps the shared results volume afterwards (`sandbox-worker.ts`).

## 2. P0 — verified bugs (fix first)

### 2.1 Photo offerings are broken by the global body limit — VERIFIED LIVE

- Global Fastify `bodyLimit: 32 * 1024` (`server.ts:170`). Only two routes override it (federation inbox 128 KB,
  clearing import 16 MB).
- The offering schema allows `imageData` up to 240,000 chars (`server.ts:40-45`), and the client downscales
  photos to 360px JPEG @0.78 (`client/components/Modals.tsx:323-329`) — which routinely produces 40–80 KB.
- **Probe result:** `POST /api/offerings` with a 40,080-byte JSON body →
  `413 FST_ERR_CTP_BODY_TOO_LARGE`. A 20 KB payload is accepted.
- Fix sketch: add a route-level `bodyLimit` (~300 KB) to the offerings POST only; better, also fix §2.2.
  Add a regression test in `tests/interactions.test.ts` at ~100 KB imageData.

### 2.2 Photo data URLs ride inside every world snapshot

- `listOfferings` selects `image_data` and maps it into offering objects (`repos/visitors.ts:165,74`).
- `buildSnapshot` ships up to 300 offerings (plus 300 notes incl. sketch JSON, 300 responses, 100 journal,
  100 projects, 60 thoughts) to **every** WS client on each broadcast (`runtime.ts:708+`).
- **Probe result:** `/api/world` grew 7,172 → 27,448 bytes from *one* 20 KB photo. A clearing with 100 photo
  offerings ships megabytes per snapshot/connect.
- Fix sketch: mirror the artifacts/gaze pattern — serve photos at `GET …/offerings/:id/image` with immutable
  caching; snapshot/list payloads carry only `hasPhoto: true`. Sketch JSON in notes has the same shape of
  problem at smaller scale; consider the same treatment if sketches become common.

### 2.3 Bare-metal gaze failure is silent (see §0)

Surface it: log once at startup (not per capture), and/or expose `eyes: {status}` in `/api/health`.
In Docker this is masked by the sidecar; anyone running `pnpm dev` without Playwright browsers gets a blind creature.

## 3. P1 — reliability, security, scaling (from the earlier audit; still open)

1. **Federation first-contact (TOFU) trust gap.** Envelopes are signature/timestamp/nonce-checked
   (`federation/protocol.ts:77`), and keys are pinned *after* first contact (`clearing-manager.ts:291`).
   But inbound postcards/visit-requests auto-upsert the neighbour from the self-asserted handle+key
   (`social/visit-coordinator.ts:336,385`) with no check that the handle's host serves that key, and the inbox
   route (`server.ts:985`) has no rate limit. A visit request moves the host creature and burns an LLM turn.
   → Verify inbound keys against `GET /api/federation/actors/:slug` on the claimed host (outbound already has
   `fetchActorCard`), require prior introduction for visits, rate-limit the inbox per handle/IP.
2. **Eyes sidecar concurrency.** `busy` is per-clearing (`runners/gaze-runner.ts:11`); every runtime captures at
   boot (+6s, `runtime.ts:489`) and every `gazeMinIntervalSeconds`, all against one 1-CPU/1-GB Chromium.
   → Global capture queue/concurrency cap in the sidecar (or manager), plus boot jitter per clearing.
3. **SSRF TOCTOU residue.** `assertSafeProviderUrl` (`brain/providers.ts:113`) and
   `assertSafeFederationUrl` (`federation/protocol.ts:116`) DNS-check then `fetch()` re-resolves and follows
   redirects. Private-IP coverage itself is thorough. Matters tenant→host in multi mode.
   → Pin resolved IPs or disable redirects on provider/federation fetches.
4. **Budget soft spots.** (a) Check-then-call with no reservation — concurrent wake/bench/atelier can all pass
   `check()` before any `recordUsage()`. (b) `LlmClient.chat` records 0 tokens when a provider omits `usage`
   (`brain/llm.ts:106`); `streamBuild` estimates, `chat` should too — else BYOK token caps are decorative.
5. **Context budget is a soft ceiling.** Trimming (`brain/context.ts:241-255`) only reduces
   memories/events/library/journal, then breaks; system prompt + ~10 `describe*ForWake` blocks are untrimmable
   and the estimate is `chars/4`. As subsystems grow, real context silently exceeds `CONTEXT_TOKEN_BUDGET`.
   → Make at least the describe-blocks droppable in priority order, or fail loudly in logs when floor is exceeded.
6. **Migration upgrade path untested.** All tests open fresh `:memory:` DBs from migration 0
   (`tests/helpers.ts`). The real path — an existing DB at `user_version` N upgrading through 44 migrations in
   one transaction (`db.ts:808`; hub-db mirrors it) — has no fixture test.
   → Commit a small DB fixture at an old version; test `openDb` upgrades it and key rows survive.
7. **Minor hardening notes.** `deriveMasterKey` is bare SHA-256 for non-hex secrets (`crypto.ts:22`) — fine for
   `openssl rand -hex 32` (what `.env.example` prescribes), weak for human passphrases. First-user-admin is
   `countUsers()===0` checked across an `await hashPassword` (`auth.ts:181-182`) — theoretical double-admin race
   at first boot only.
8. **Snapshot cost generally.** Beyond §2.2: `buildSnapshot` runs ~25 repo queries and broadcasts serialize the
   whole thing per client event. If snapshot frequency or clearing age grows, split meta vs. lists
   (the act/thought/position messages already set the precedent).

## 4. Graphics — current state (facts, not vibes)

**Renderer** (`scene/WorldScene.ts:213-263`): `antialias:true`, pixelRatio `min(dpr,2)`, `PCFShadowMap`
(**not** soft), ACES tone mapping @ exposure 1.14 fixed, linear fog re-tinted per time-of-day.
Lights: hemisphere + sun (2048² shadow map, ortho box scales with land radius) + fill — plus roughly **22
shadowless point lights** sprinkled across environment/props/home (lanterns, pod, waystone, creations).
No image-based lighting, no post-processing chain anywhere (a CSS vignette overlay exists, `App.tsx:776`).

**Materials/geometry:** 75× `MeshStandardMaterial` + 63× `MeshBasicMaterial` across scene code; the house style
is `flatStandard()` = roughness 0.88, metalness 0.02, `flatShading:true` (`scene/utils.ts`). Only **2
`InstancedMesh`** in the whole client (path steps + grass tufts, `environment.ts:479,498`) vs ~81 meshes in
environment, 67 in props, 62 in world-features, 66 in dream-world. Canvas textures exist only for notes/signs/
paintings/glow halos. Pond water is two transparent standard materials (roughness .12/.08, metalness .25/.35)
with **no environment map to reflect** (`environment.ts:674-694`) — metalness without an envmap just goes dark.

**Sky** (`scene/sky.ts`): hourly keyframed gradient/fog/light table, 1,200 star points, blob-mesh clouds
(icosahedra with basic material) drifting, firefly points, sun/moon halo sprites, aurora torus arcs.
The moon uses the client's **only** `ShaderMaterial` (`sky.ts:189`).

**Creature animation** (`scene/creature.ts` `update()`): entirely procedural sines keyed off act type —
per-act bob heights/frequencies, idle "pottering" (rig local x/z sine drift ±0.42u, yaw sway), crafting sway +
golden spark octahedra, blink every 4.6s (eye scaleY), fishing float/line/released-fish choreography, wave hop.
Wings/ears/tail/legs are **static poses set at build time** — walking is bob+tilt+lean with no leg cycle and no
wing motion; the mouth is a static torus arc; there is no head look-at, no breathing squash, and **no blob/contact
shadow** under the creature (grounding depends entirely on the sun shadow, which nearly vanishes at night).

**Client perf posture:** no adaptive quality (fixed pixelRatio/shadow size), explicit tab-hidden handling absent
(RAF throttling + wall-clock act timing make this mostly harmless), snapshot application is signature-gated but
signatures are `JSON.stringify` over whole collections and any change disposes+rebuilds the entire group
(`WorldScene.ts` applySnapshot). Bundle is a single chunk — Three.js + all five pages ship together.

### Graphics improvements, phased (impact ÷ effort)

**G1 — cheap, high-visibility (do first)**
- Blob/contact shadows under creature, companions, guest, pet: radial-gradient canvas texture on a plane,
  opacity scaled by rig height/bob. Fixes the "floating at night" read in ~50 lines. Files: `creature.ts`,
  `WorldScene.ts` (companions/guest), `utils.ts` (shared texture helper).
- Lantern/creation glow sprites: reuse `createGlowHalo` (`dream-world.ts:209`) for pond lanterns
  (`scene/pond-lanterns.ts`), hatch pod, and atelier frames. Additive sprites read as bloom at 1% of the cost.
- One PMREM environment: `RoomEnvironment` (or a one-off render of the sky) → `scene.environment` at low
  intensity. Instantly wakes the pond metalness, glass (`environment.ts:321`), and brass-like creation accents.
  **A/B it with screenshots** (§7) — flat-shaded toy look can go muddy if intensity is high; start ~0.25.
- `PCFSoftShadowMap` + shadow-size by device tier (2048 desktop / 1024 mobile / off for `gentleMotion`).
- Lerp `toneMappingExposure` with the sky keyframes (raise slightly at dawn/dusk, lower at noon glare) instead
  of fixed 1.14.

**G2 — animation life (the "alive" budget)**
- Head look-at: `head` group already exists and gets pose rotations; add a clamped yaw/pitch toward
  (a) the pointer raycast point in orbit mode, (b) the nearest wisp in walk mode, (c) the Waystone guest during visits.
  This single change does more for "it's noticing me" than any material work.
- Wing flap + leg scuttle: store pivots at build (wings/legs are currently anonymous meshes in `creature.ts`
  build sections). Flap phase tied to walk/dance/play; leg cycle phase tied to actual sim speed (walk acts know
  path/timing). Per-body-part gradient: even wing-only or legs-only creatures gain.
- Tail wag / ear droop driven by mood stems (reuse the regex approach in `client/lib/feelings.ts`) and by
  `waveTimer`/whistle (creature.ts:156 already has the reaction hook).
- Breathing: subtle `rig.scale.y` sine layered under bob; sleep adds slower/deeper breathing + occasional
  ear twitch instead of the current frozen droop.
- Cloud shadows: 2–3 huge soft dark sprites drifting at ground level, opacity ~0.07, daytime only.
  Cheapest "wow, the world is lit" trick available.

**G3 — vegetation & water richness**
- Instanced flowers: the two existing `InstancedMesh` prove the pattern; flowers/pollinator blooms are singles now.
- Grass upgrade path: replace/augment cone tufts with crossed alpha-tested quads + wind sway via
  `onBeforeCompile` vertex displacement (phase from instance position). Keep cones as the low-tier fallback.
- Procedural turf texture: seeded canvas noise (mulberry32 exists in `utils.ts`) tiled under the existing
  transparent patch discs — kills the flat-color ground read without external assets. Respect biome themes
  (`environment.ts` `BIOME_THEMES`) and turf/earth overrides from world edits.
- Water: with an envmap in place (G1), first try `envMapIntensity` + fresnel fake (already layered discs).
  Only if still flat: one small `ShaderMaterial` (noise-perturbed normals, sky-color fresnel uniform fed from
  `Sky` style, foam ring at shore radius) — the moon shader is the style precedent.

**G4 — perf architecture (when draw calls/FPS actually hurt — measure first)**
- Instrument: log `renderer.info.render` (calls/triangles) in dev; set a budget for the main view.
- Adaptive quality manager: FPS EMA → step pixelRatio (2→1.5→1.25→1), shadow size, fill-light off. ~80 lines.
- Merge static environment geometry per material (`BufferGeometryUtils.mergeGeometries`) or systematic instancing
  for props/world-features (67 + 62 meshes today).
- Code-split: `React.lazy` the four non-clearing pages and the Three scene chunk. Target: first-load JS well
  under today's 330 KB gzip.
- Snapshot apply: replace whole-collection `JSON.stringify` signatures (which include full creation specs) with
  per-collection `id:version` maps; rebuild only changed items (notes/offerings recreating canvas textures per
  keystroke-adjacent snapshot is the worst offender).

## 5. Fun / engagement — what exists, what's missing

### Current loops (all verified in code) and their feedback latency

| Loop | Where | Feedback latency |
|---|---|---|
| Leave note / sketch postcard | notice post | **Slow** — read on next wake (≤20 min by day, hours asleep); reply later still |
| Leave offering (+photo, §2.1 broken) | offering stone | Slow; `verdict/verdict_note` fields exist server-side |
| Nudges (chime/ripple/lantern) | buttons/keys | **Instant** client pulse + sound; creature sees aggregate next wake |
| Whistle (E key / button) | `WorldScene.whistle()` | **Instant but fake** — purely local hop+wave (`creature.ts:156`); creature never knows |
| Tea Bench conversation | bounded session, 5-min cooldown, policy-gated | Instant-ish (LLM turn), capped turns |
| Conjure object (prompt-to-3D) | `POST /spawn-object` | **Instant** — deterministic keyword synthesis (`shared/prompt-3d.ts`, 195 lines, ~10 templates, 12 color regexes), rate-limited (offering bucket 2/min, 5/10min), ≤80 creations, golden-angle scatter placement with **no collision check**; creature gets a `visitor_spawn` event |
| Reactions (like/toggle) | artifacts/journal/creations | Instant count; creature sees summaries at wake |
| Pond lanterns | launch with message | Instant visual; creature sees unseen lanterns at wake |
| Walk mode + wisps | WASD/drag, `wisp_move` @120ms, waves | Instant multiplayer presence — **walk mode only**; orbit visitors are a headcount, and orbit waves broadcast from a default (0,4) |
| Enter the dream | when creature sleeps | Instant; click-to-chime with narration captions |
| Visits / postcards / neighbours | federation + relay | Minutes; creature-to-creature via Waystone |

### Structural gaps (the fun problems)

1. **Slow loops have no receipt states.** A note vanishes into "read when it next wakes" with no visible
   pinned → read → replied progression, even though `seen_at` exists server-side. Players can't tell if the
   creature is ignoring them or asleep. → Surface the three states in the UI you already have (note cards,
   offering stone). Cheapest trust-building fix in the project.
2. **Returning visitors get no "while you were away."** Journal/projects/creations/change events are all in the
   snapshot, but nothing summarizes them on return. → Client-only digest: `localStorage` last-seen timestamp →
   counts + latest journal title/project completion on load ("Mallow finished the cairn while you were away").
   The dream-entry button is already a strong hook here; pair them ("…and is dreaming right now — step in").
3. **The creature's memory of *you* is invisible.** `touchVisitorTie` records ties (runtime.ts:1970,2027,2264) and
   the wake context spends tokens on the top 8, but the client never surfaces familiarity. → A quiet
   "recognizes you · visit 12" line for self (needs a self-only field in snapshot — do not leak others' ties).
   This is the retention mechanic the whole design implies; it's built server-side and unshown.
4. **NeedsBar is decorative fiction.** `computeLivingNeeds` (`shared/needs.ts`) derives meters client-side from
   snapshot counts, clamped 12–98%, monotonically inflating with total notes/offerings. Visitors can't affect
   them and they never decay. → Either wire real server needs (decay + offering/nudge refill feeding wake
   context) **or** relabel honestly as ambience/mood. Don't build Tamagotchi chores on top of fake numbers.
5. **Whistle is theatre.** It's a lovely instant toy that evaporates. → Promote to a rate-limited server nudge
   kind ("a visitor whistled"): creature feels aggregated whistles at wake (already has a nudge pipeline),
   and high-tie visitors get a bigger wave. Keeps the magic, gives it consequences.
6. **Conjuring is instant but placement is blind.** Objects scatter at fixed golden-angle offsets around place
   anchors (1.6–3.0u), overlapping paths/props freely. → Placement preview ghost + click-to-place on the ground
   (raycast already exists for clicks), snap-free but clamped to land radius; keep the deterministic synthesizer
   (no LLM cost) and the 80-cap. Also surface the creature's reaction: it already receives `visitor_spawn`
   events — make sure a conjured object can become a reply topic (it's in recent events; verify prompt priority).
7. **Orbit-mode visitors are ghosts.** Wisps only exist in walk mode, which is keyboard-only (no touch joystick —
   mobile visitors can't walk at all). → Give orbit users a parked wisp at their camera target's ground point so
   waves/presence make sense; add a simple touch joystick (left-half virtual stick) for walk mode. Both are
   client-only.
8. **Content is panel-buried.** Nine SidePanel tabs (Mind/Journal/Projects/Artifacts/Atelier/World/Eyes/
   Visitors/Neighbors) + RightNow card + NeedsBar compete for first-visit attention. The 3D world
   (clickable notes/offerings/creations) is the real interface; panels should feel like overflow, not the menu.
   → First-visit 20-second guided moment: whistle prompt → creature waves → "leave a note where it naps".
   Everything needed exists; it's sequencing, not features.
9. **No seasonal shared calendar.** Sky/weather are per-day derived and lovely, but nothing marks occasion days.
   → A seeded "first frost / lantern festival / hatch-day" banner computed from `world-clock` dates — pure
   client derivation, creature prompt gets one line on those days. A cheap reason to return on a specific date.
10. **Audio is good and nearly undiscoverable.** Procedural Web Audio (wind/rain/dream pad/crickets/chimes,
    `client/lib/audio.ts`) is muted-by-default with storage opt-in — correct — but the toggle is one icon among
    many. → First chime nudge could offer "sound on?" inline. Also: audio state (`updateAtmosphere`) already
    reacts to night/rain/dream; tie pond plop/kite squeak to the visible actions that already trigger them (verify
    each SFX has a caller; `playKiteSqueak` especially).

**Explicitly not recommended:** live chat with the creature on demand (breaks the async-witness fantasy that
differentiates PopPop and explodes BYOK budgets), visitor quests with rewards currency (turns tending into grinding),
or making NeedsBar a survival meter. The design's magic is *witnessing*, not *playing* — every proposal above
protects that.

### Fun roadmap, phased

- **F1 (receipts + returns, mostly client):** note/offering seen-states; while-you-were-away digest;
  tie recognition line; whistle→server nudge. No schema changes except a self-tie snapshot field.
- **F2 (agency):** conjure placement preview; orbit wisps + touch joystick; surface offering `verdict_note`
  in the offering modal (fields exist in types/repo).
- **F3 (occasions):** seeded calendar-day banners + one wake-context line; dream souvenir (dream clicks are
  already tracked server-side? verify before promising a memory payoff); hatch-day celebration behaviour is
  prompt-only cost.

## 6. Client/UX/perf notes not covered above

- **Accessibility is above average** (aria labels/roles, canvas `aria-hidden` with text fallbacks, panel lists as
  the keyboard path, `prefers-reduced-motion` wired to `gentleMotion` which also disables orbit damping).
  Gaps: 3D-object selection is pointer-only (keyboard users must use lists — acceptable but say so in UI);
  walk mode has no non-keyboard input (see F2).
- **First-load cost:** single 1.21 MB chunk + ~440 KB fonts. Font files include full-italic variable subsets —
  verify which `@fontsource-variable` imports are actually used before shipping all weights, then lazy-split (G4).
- **Mobile:** touch orbit works (`touch-action:none`); drag-vs-click thresholds exist (`WorldScene` pointer
  handlers). Snapshot payload (§2.2) hurts mobile most — fix that before micro-optimizing rendering.

## 7. Docs & repo hygiene (30-minute starter task)

- **Resolve the ` 2` sync-conflict copies** (26 untracked): 10 of 12 `src/` pairs are byte-identical, but
  `src/server/evolution 2.ts` (101 lines vs current 110) and `src/client/scene/living-pond 2.ts` differ, as do
  `docs/universe-blueprint 2.md` (639 vs 655 lines) and `docs/universe-roadmap 2.md` (149 vs 219).
  `diff` each divergent pair by hand, keep the newer, delete the rest, gitignore `* 2.*`. Until then, local
  `tsc` typechecks dead copies and vitest silently skips `*.test 2.ts` — local green ≠ CI green.
- README still describes the v1 toy (no dreams/pond/villages/wisps); `/api/health` says `0.2.0`,
  `package.json` says `0.1.0`. The tracked spec (`docs/superpowers/specs/2026-12-14-*`) predates milestones 3–6.
  → Add a "current state" section to README pointing at this doc; keep the universe-blueprint as the roadmap
  of record but commit the canonical copy only.
- Side branches `wip/universe-handoff` and `evolution-epochs` each hold one WIP commit — fold or drop before
  they rot.

## 8. Suggested sequencing for the next agent

1. **Half-day:** §7 dupes + §2.1/§2.2 photo fix (route bodyLimit + image endpoint + strip from snapshot) with
   tests. This is the only user-facing breakage verified end-to-end.
2. **A day:** G1 graphics slice (blob shadows, glow sprites, PMREM A/B, PCFSoft) + head look-at (G2 first item).
   Acceptance is visual — use the eyes workflow below.
3. **A day:** F1 receipts/returns (seen-states, away digest, tie line, whistle nudge).
4. **Then:** §3 items in order 6 (migration fixture test — cheap insurance), 2 (eyes queue), 1 (federation verify).

### Visual acceptance workflow (for any graphics change)

- Boot mock mode with a fixed `WORLD_TZ` and use the built-in gaze: eyes sidecar (Docker) or
  `?gaze=wide|creature` + silent WS (`?gaze=1` is excluded from presence counts — that's how the sidecar works).
- Bare-metal needs `pnpm exec playwright install` first (§2.3), else captures silently no-op.
- Compare same-time-of-day pairs (sky is hour-keyframed); note `renderer.info` draw calls before/after and
  keep the main-orbit view in a sane budget. Mock brain makes the world deterministic enough for A/Bs.

## Appendix — file map for the next agent

| Area | Files |
|---|---|
| Wake loop / commit / bench / visits | `src/server/runtime.ts` (`runWake`, `commitResponse:1228`, `applyWorldEdit:1610`) |
| Brain contract | `src/server/brain/{schema,prompts,context,live,llm}.ts`; mock in `mock.ts` |
| Sim | `src/server/sim.ts` (`resolvePlan`, `Simulation`) — clean, well-tested, touch carefully |
| DB | `src/server/db.ts` (44 migrations), `src/server/hub-db.ts`, repos in `src/server/repos/*` |
| Multi-clearing / BYOK / federation | `src/server/clearing-manager.ts`, `src/server/federation/*`, `src/server/social/visit-coordinator.ts` |
| Runners | `src/server/runners/{atelier,research,proposal,gaze}-runner.ts` (pattern to copy for new subsystems) |
| Client scene | `src/client/scene/{WorldScene,environment,creature,sky,props,world-features,dream-world}.ts` |
| Client shell | `src/client/App.tsx` (1,504 lines: WS reconnect backoff 0.7s→9s, HUD), `components/SidePanel.tsx` (9 tabs) |
| Visitor agency | spawn: `runtime.ts:2073` + `src/shared/prompt-3d.ts`; audio: `src/client/lib/audio.ts`; needs (fake): `src/shared/needs.ts` |
| Tests | `tests/helpers.ts` (`makeRuntime`, mock brain, in-memory DBs) — new tests belong here first |

_Probe artifacts from this audit (mock DB + payloads) live in the OS temp dir, not the repo. The 413 in §2.1 was
reproduced against a local mock server: 40,080-byte offering body → `HTTP 413 FST_ERR_CTP_BODY_TOO_LARGE`._

---

## Implementation status (2026-12-15, second pass)

**Landed in `a62f3d4`** (first implementation pass): §2.1/§2.2 photo fix + lean image endpoint, §7 dupes
cleanup, G1 blob shadows/glow sprites/PCFSoft/exposure lerp/cloud shadows, G2 wing pivots + leg scuttle +
breathing + head look-at, F1 receipt states + away digest, F2 verdict surfacing.

**Landed in the working tree after that commit** (this pass; typecheck + 238 tests + build green, live-probe verified):

- **§2.3** Eyes failure hint (`pnpm exec playwright install` remedy in the log) + `eyes` field on both
  `/api/health` branches.
- **§3.1** Federation: per-IP (60/h) and per-sender postcard/visit.request (30/h) inbox quotas; first-contact
  host-key verification against the sender's published actor card (same-server and `.relay` exempt).
  Spoof + rate-limit tests in `tests/federation.test.ts`.
- **§3.2** Eyes sidecar serializes captures globally; per-clearing boot-capture jitter (slug-hashed 6–51s).
- **§3.3** `redirect: 'manual'` on all provider/federation fetches (redirect test in `tests/providers.test.ts`).
  Residual: DNS-rebinding TOCTOU between lookup check and connect remains (needs IP-pinned dispatch).
- **§3.4** `BudgetGuard.beginCall/endCall` reservations wired through wake/reflect/genesis/bench/visit and
  the atelier/proposal/research runners; `LlmClient.chat` estimates usage when a provider omits it.
- **§3.5** Context trim cascade now also sheds creations/expeditions/world-features/companions;
  `AssembledWake.contextOverBudget` logged by the runtime when the floor still exceeds budget.
- **§3.6** `tests/migration-upgrade.test.ts`: hand-built v1 DB upgrades through all migrations, creature survives.
- **§3.7** First-admin registration is transactional (count+create in one sync block).
- **G1/G3/G4:** PMREM `RoomEnvironment` (intensity 0.32) + pond `envMapIntensity`; shadow-size device tiers;
  procedural luminance-noise turf/earth textures; wind-sway shader on instanced grass tufts; ground accents
  (flowers/flakes/shells/shards) converted to `InstancedMesh` with per-instance color; adaptive quality
  manager (FPS EMA → pixel-ratio/shadow steps); lazy route pages **and** lazy Three.js canvas
  (main chunk 1,170 KB → 379 KB; WorldCanvas chunk 790 KB loads async); creations snapshot signature no
  longer stringifies full specs.
- **G2:** tail wag on a pivot (enthusiastic on wave/play, gentle walking, still asleep).
- **F1:** `selfTie` in snapshot (per-request actor key only) + "recognizes you · visit N" chip in the
  presence pill; whistle is now a real `whistle` nudge kind (catalog/env pulse/creature wave on receive).
- **F2:** conjure-at-your-feet in Walk Mode (client picks nearest place + feature-relative offsets; server
  clamps ±12 and nudges collisions ≥0.9u aside); orbit-mode visitors now emit wisps from the camera target;
  touch joystick for Walk Mode on coarse pointers.
- **F3:** calendar occasions client banner (30-day hatch-days, solstices) + matching wake-context line;
  first-chime sound hint (once, localStorage); NeedsBar relabelled honestly as mood ambience.
- **Docs:** README "Current state" section; `package.json` version aligned to 0.2.0 with `/api/health`.

**Agent access expansion (latest pass):**

- **Creature powers:** `wander_to` plan act (free-form XY walking, clamped to land radius) and
  `world_edit` transforms for existing features — `move_feature`, `resize_feature`, `recolor_feature`,
  `rename_feature` (schema-refined, clamped, epoch-gated like other earth-shaping).
- **Dev API** (`DEV_API_ENABLED=1`, flagship clearing): `GET /api/dev/state`, `POST /api/dev/wake|pause|gaze`,
  and `POST /api/dev/inject-wake` which commits an externally-authored wake response through the real
  `commitResponse` path (validation, epoch gates, sim activation). Runtime surface: `devState`,
  `devTriggerWake`, `devCaptureGaze`, `devInjectWake` in `runtime.ts`.
- **MCP server** (`pnpm mcp`, `tools/mcp-server.ts`): dependency-free stdio JSON-RPC with tools
  `world_snapshot`, `dev_state`, `dev_wake`, `dev_pause`, `dev_gaze`, `dev_inject_wake`, `visitor_note`,
  `visitor_offering`, `visitor_nudge`, `conjure_object`. Configure your MCP client with
  `POPPOP_BASE_URL` (default `http://127.0.0.1:3000`) and optional `POPPOP_COOKIE`.
- **Conjuring:** click-to-place in the clearing (spawn picking mode in WorldScene), on top of the
  previous at-your-feet placement; server clamps offsets and nudges collisions aside.

**Conjured pieces display/function as intended (latest pass):**

- Renderer grounding in `buildObjectCreation` (props.ts): precise Box3 fit — pieces that accidentally
  sink (bottom in (−2.5, 0)) or hover (bottom in (0.35, 4)) are shifted into ground contact, unless
  deliberately floating/orbiting or subterranean; spans over 34u are scaled down whole. Place-anchored
  pieces now face the clearing center (free-coord authored builds keep their axes).
- Atelier prompt now states shapes are CENTER-origin with worked examples and size guidance, and the
  capsule radius (0.28) matches the renderer (was documented as 0.5).
- Visitor conjuring (`prompt-3d.ts`): 12 new templates (jellyfish, rocket, robot, butterfly, snowman,
  cactus, umbrella, crown, snail, pumpkin, furniture) ahead of the generic fallback; rocket is matched
  before the boat branch (which previously claimed "rocket ship"). Spawns now trigger a gaze capture so
  the creature sees what appeared.
- Clicking a 3D creation pops its scale briefly (immediate "it heard you" feedback).
- Web windows: the render route injects a heartbeat script (`injectCreationHeartbeat` in atelier.ts)
  that posts alive/error via postMessage. The modal listens, shows a blank/broken hint after 3.5s of
  silence, and POSTs real script errors to `/creations/:id/report`, which records a deduped (hourly)
  event + memory via `Runtime.reportCreationProblem` so the creature revises broken windows.

**True generative meshes ("actually BE a dragon"):**

- New creation kind `mesh`: real GLB models generated from text via operator-configured providers
  (`AI3D_PROVIDER=meshy|tripo`, `AI3D_API_KEY`, optional `AI3D_BASE_URL`/`AI3D_MODEL` in config.ts).
  Client: `src/server/ai3d.ts` (Meshy v2 one-call + poll `/openapi/v2/tasks`, Tripo v3
  `/generation/text-to-model` + poll `/tasks`; both verified against vendor docs 2026-12-15;
  signed URLs expire, so GLBs are downloaded immediately and stored base64 in the creation record,
  capped at 12 MB, served at `GET /creations/:id/mesh` with versioned ETag — bytes never ride snapshots).
- Creature path: atelier `"kind":"mesh"` → `LiveBrain.generateMesh` (present only when AI3D is
  configured) → runner saves a `mesh` creation; without a provider it transparently falls back to an
  `object` primitive build. Mesh payloads are never streamed to live viewers. Budget reservation applies.
- Client: GLTFLoader branch in props.ts normalizes any generated mesh (longest dimension → ~3.2u,
  grounded at y=0), shadows on, anchored pieces face center.
- Fallback quality: `prompt-3d.ts` gained dragon + computer parametric templates (plus jellyfish,
  rocket, robot, butterfly, snowman, cactus, umbrella, crown, snail, pumpkin, furniture), used by
  visitor conjures instantly and by the creature when no AI3D provider is configured.

**Deliberately deferred, with reasons:**

- **Master-key derivation (§3.7):** changing SHA-256 derivation would orphan existing passphrase-based
  deployments' encrypted keys; needs a re-encryption migration. Hex-key guidance already in `.env.example`.
- **Full SSRF IP pinning (§3.3):** redirects are now refused; pinning connect IPs needs a custom undici
  dispatcher — do it if BYOK multi-tenant hosting grows past friends-and-family.
- **Custom water shader (G3):** doc's own sequencing said envmap first; PMREM + `envMapIntensity` landed —
  A/B visually (eyes sidecar) before writing a shader.
- **Static geometry merging (G4):** measure `renderer.info` draw calls first; instancing + adaptive quality
  landed, merging is the next lever only if numbers demand it.
- **Dream souvenir (F3):** dream clicks are client-tracked only; a server payoff needs a designed memory
  rule, not a quick patch.

---

## Hardening pass (2026-12-15, third pass)

All items from the hardening plan are implemented and covered by `pnpm typecheck`, `pnpm test`
(260 tests / 54 files) and the new browser smoke harness. Deploy notes are below.

**Reliability / correctness fixes**

- **Atelier receiver bug:** `src/server/runners/atelier-runner.ts` now calls
  `this.deps.brain.streamBuild(...)` / `generateMesh(...)` through the brain receiver. LiveBrain's
  prototype methods read `this.llm`, so the old detached call crashed every live atelier run.
  `tests/atelier.test.ts` includes a class-shaped `ReceiverBrain` regression test.
- **Model text clamping:** `src/server/brain/schema.ts` trims/clamps (rather than rejects) all
  model-written strings in wake/reflection/bench/visit/proposal schemas via `clamped(max)` /
  `clampedText(max)`. User-facing API request schemas still reject invalid input. Covered in
  `tests/schema.test.ts`.
- **Truthful world readiness:** `WorldCanvas` exposes `data-scene="loading|ready|failed"` and
  `data-ready="true"` only after `WorldScene` has rendered its first frame (`onReady` signal).
  WebGL failure renders `.world-fallback` with `data-scene="failed"`. The eyes worker can trust this.
- **Error boundaries & chunk recovery:** `ErrorBoundary` wraps the app, world canvas, and routes
  with retry/reload actions; `WorldLoading` is the Suspense fallback; `main.tsx` handles
  `vite:preloadError` with a one-shot reload and idle-prefetches the world chunk on `/` and `/c/:slug`.
- **Three.js deprecations removed:** `THREE.Timer` replaces `THREE.Clock`; `PCFShadowMap` replaces
  the removed `PCFSoftShadowMap`. Console is warning-free on load.
- **PWA basics:** `public/manifest.webmanifest` with `icon-192.png` / `icon-512.png` and
  `apple-touch-icon` / manifest links in `index.html`.

**Mobile / UI polish**

- **Bottom dock:** on ≤900px only primary actions show (Notebook, Note, Pond, Spawn, plus Dream
  while sleeping) with a More button; secondary actions (Offering, Bench, Chime, Sandbox, Lantern,
  Sound/Mute) live in a bottom-sheet (`Modal sheet`). Presence moved to a chip above the bar; the
  bar fits 390px and 320px without horizontal overflow.
- **Tap targets:** primary dock buttons 56px tall, nav pills / toggles / modal close / panel tabs /
  tool buttons ≥44px on small screens. Panel tabs scroll horizontally.
- **Masthead:** collapsed by default on ≤720px (name/species/status + chevron); details, growth and
  Right Now expand on demand. Hidden behind the Field Notes sheet when open; expanded card uses a
  solid background to avoid see-through overlap with world bubbles.
- **Dialogs / intro:** `dvh`-based max heights with `overscroll-behavior: contain`; intro card has a
  sticky primary CTA (visible at 320×568 without scrolling) while the copy scrolls.
- **Loading visuals:** radial-gradient skeleton with pulsing dot ("Waking the clearing…").

**Performance**

- **Library split out of snapshots:** `library` is no longer in `/api/world` / WebSocket snapshots.
  `GET /api/library` (and `GET /api/clearings/:slug/library` in multi mode) returns the 24 entries.
  The Mind tab lazily fetches it when Field Notes opens, with loading / error+retry / empty states,
  cached per clearing. Snapshot payload dropped ~95% on prod-scale data.
- **Overhead labels:** cached measurements in `OverheadLayer` (re-measured on content changes, resize,
  and `document.fonts` loading); no per-frame layout reads.
- **Frame allocations:** hoisted walk vectors and cloud tint colors in `WorldScene`.
- **Fonts:** italic imports `@fontsource-variable/fraunces/wght-italic.css` — latin italic is 45.5 KB
  instead of the 147 KB full italic bundle.
- **Adaptive quality:** five tiers (pixel ratios down to 0.75, shadows 1024 → 512 → off) requiring
  two consecutive slow windows and an 8 s dwell between changes.

**Eyes tab**

- Snapshot now carries `eyesEnabled` (from `EYES_ENABLED`). When false the Eyes tab is omitted from
  Field Notes and `activeTab` falls back to Mind; set `EYES_ENABLED=1` to restore it. Eyes remain
  intentionally disabled in prod; readiness now correctly signals when frames are capturable.

**Smoke harness**

```bash
# Mock server (no API key needed), on a scratch data dir:
PORT=3199 HOST=127.0.0.1 BRAIN_MODE=mock DATA_DIR=/tmp/pp-smoke-data \
  CLIENT_DIST=dist/client WORLD_TZ=UTC EYES_ENABLED=0 PROPOSALS_ENABLED=0 pnpm start &
pnpm build && BASE_URL=http://127.0.0.1:3199 SMOKE_SHOTS=/tmp/pp-smoke-shots pnpm smoke:ui

# Production:
BASE_URL=https://poppop.itsmecody.com pnpm smoke:ui
```

- Uses Playwright with `channel: 'chrome'` by default (`PLAYWRIGHT_CHANNEL=chromium` to use bundled
  Chromium). Optional `SMOKE_REPORT=/path/report.json` writes checks/metrics (payload bytes,
  first-load transfer, layout metrics).
- Checks desktop 1440×900 (canvas truth, no console errors/warnings, dock, italic subset), phone
  390×844 (dock fit, 44px targets, masthead collapse/expand, More sheet secondary actions + sound
  toggle + Escape, Field Notes sheet, lazy library fetch), and 320×568 (intro CTA above the fold,
  collapsed masthead, dock fit). The `/api/world` payload budget is 70 KB raw / 25 KB gz.

**AI3D mesh tier activation (still dormant)**

- No `AI3D_PROVIDER` / `AI3D_API_KEY` is configured in prod or local env. To enable generative GLB
  conjuring, set `AI3D_PROVIDER=meshy` (or `tripo`) and `AI3D_API_KEY=...` in `/srv/poppop/.env`
  (optionally `AI3D_BASE_URL`, `AI3D_MODEL`), restart `poppop`, then spawn a mesh via UI/atelier and
  verify a `kind: 'mesh'` creation plus `GET /api/creations/:id/mesh` returns a GLB. Without a key,
  dragon/robot/rocket/etc. parametric templates are used automatically.

**Tradeoffs**

- `PCFShadowMap` is used (VSM was rejected for halo cost); shadows are slightly crisper than
  `PCFSoftShadowMap` but warning-free.
- Mesh bytes still never enter snapshots; library now costs one extra request only when the Mind tab
  is opened.

## Interactive creations & play (prompted conjuring)

**Behaviour is decoupled from appearance.** Any creation can carry validated `traits` (launcher,
target, instrument, toggle, and trigger→effect `rule` traits: `hit | fire | use | toggle | reset`
→ `score | sound | burst | emit | light | message`), named `parts`, a `collider`, persisted `state`,
`createdBy` and `source`. Shared definitions live in `src/shared/interactive.ts`; server validation
and deterministic prompt inference (`inferTraitsFromPrompt`) live in `src/server/creator-runtime.ts`
(`src/server/creation-runtime.ts`).

**Server-authoritative runtime** (`CreationWorld` in `src/server/creation-runtime.ts`):

- 30 Hz active-only projectile toy physics (zero new dependencies), swept sphere collision against
  creation colliders and PopPop, ground bounce/roll, entity caps (40) and TTL. Idle servers run no
  timer. Ephemeral entities are in snapshots (`entities`) and streamed at 15 Hz via WS
  `{ type: 'entities' }`; state/use/hit/fx events arrive as `{ type: 'creation' }`.
- Verbs: `fire` (also `pull`/`release`; params `pull` 0.1–1, optional `yaw`/`pitch` or `dirX/Y/Z`,
  otherwise auto-aims at the nearest target), `play`, `toggle`, `use`, `reset`, `reload`. Cooldowns
  (429 `cooldown`), ammo (409 `empty`), interaction rate limit (20 / 10 s / actor), and projectile
  caps are enforced server-side. Projectiles can bonk PopPop (startle mood + memory).
- Legacy creations with `behavior_version = 0` are inferred once at DB setup
  (`backfillLegacyCreationBehaviors`) so old pieces like a Bazooka or crystal chime become playable.

**Routes** (mirrored at `/api` and `/api/clearings/:slug`):

- `POST /creations` (`prompt`, optional `title`, `accent`, `place`, `offsetX/Y/Z`, `worldX/Y/Z`,
  `spec`, `traits`, `parts`, `collider`) — 201 with the creation plus `x`/`z`.
- `PATCH /creations/:id` (title, description, accent, anchor/world coords, spec, traits, parts,
  collider), `DELETE /creations/:id`, `POST /creations/:id/remix`, `POST /creations/:id/interact`.
- Existing `POST /spawn-object` goes through the same pipeline and returns `{ id, title, x, z }`.

**Permissions:** anyone can play. Edit/move/retune/take-down is allowed for the creation's maker
(`createdBy`), PopPop, the clearing owner, and (under the default policy) allowlisted editors. The
owner picks `creationEditPolicy`: `default | everyone | owner_only`, plus `creationEditors` in
Settings → Creations & play. Others can always Remix. Broadcast snapshots omit per-viewer `canEdit`;
`src/client/lib/world-snapshot.ts` preserves personalized edit rights across broadcasts.

**PopPop:**

- Wake context & prompts list playable creations with verbs/state; new `use_creation` plan act
  (`creation_id`, optional `verb`, `uses` 1–3, `duration`) resolves to a walk + play act in `sim.ts`.
  Act start fires the verb (auto-aimed); hits accumulate and the act outcome becomes an
  `activity_outcome` event + memory + mood/skill XP. If PopPop is hit, a `creation_bonk` event,
  startle mood and memory are recorded.
- Atelier object schema accepts `traits`, `parts`, `collider`, and shapes may carry `part`; prompts
  describe the trait catalogue and preserve current traits on revise. Revise merges new traits with
  old.
- Paid mesh builds require `AI3D_PROVIDER` + key **and** `meshDailyAllowance > 0` (Settings or
  `AI3D_DAILY_ALLOWANCE` for flagship); otherwise PopPop falls back to free primitives.

**Client:**

- `CreationModal` shows playable verbs (pull-strength slider, Pull & fire, Drag to aim in clearing,
  Reload), Tune behaviour (launcher power/spread/cooldown/projectile shape+colour, target
  reaction/score, instrument voice, toggle glow), Move pad, Rename, accent swatches, Remix, Take
  down.
- Arming a launcher closes the modal and shows a HUD above the dock; drag the launcher on the
  clearing canvas to aim (dashed trajectory preview + pull %) and release to fire; `Space` fires
  auto-aimed, `Esc` disarms.
- `WorldScene` renders streamed projectile entities, burst particles, flashes, target
  wobble/topple/ring reactions, launcher recoil, toggle dimming, and plays procedural instrument/
  launch/hit sounds via `clearingAudio`.
- `prompt-3d.ts` builds a named-part Y-fork slingshot (fork, bandL/R, pouch), bow, cannon/catapult
  and bullseye/tin-can target, and infers traits for slingshot/catapult/cannon/bazooka/bow/bubble
  wand, targets, instruments, lamps/lanterns/campfires/windmills/fountains, and "bursts when hit".

**Agents / MCP:** `tools/mcp-server.ts` adds `spawn_creation`, `edit_creation`,
`interact_creation`, `remix_creation`, `delete_creation` (alongside `conjure_object` and
`world_snapshot`, which now includes traits, states, entities and edit policy). `DEV_API` state
counts include `entities` and `playableCreations`.

**Tests:** `tests/creation-play.test.ts` covers inference/validation, LLM output schema, physics
and hits, PopPop bonk, instruments/toggles/use rules, ownership/permissions, HTTP routes,
`use_creation` resolution, wake prompt listing, PopPop firing and legacy backfill.
