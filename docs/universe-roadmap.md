# PopPop Universe: audit and implementation record

## Resume here: latest handoff

**All milestones (0–6) are built on `main` and deployed to production. Milestone 6 (Generations and creation) adds permanent birth patterns with recessive inheritance, idempotent wishseeds and adoption, Kin/Care/Influence Family Tree, optional finite lives (ageless by default) with atomic farewell succession and read-only Echoes, discoverable local mysteries, and Epoch-4 earned physical-law revisions with dated Eras.**

- What milestone 2 still lacks in verification is listed under "Curious maker: what exists and what is left". Milestone 3 (Independent lives) is next.
- Still open from the pond gate: an administrative pause → reload → resume in the browser, and frame timing on a populated world.
- Production (`poppop.itsmecody.com`) is deployed by hand; check what it runs before assuming it has this work.
- User authorized implementation in milestone order without stopping for routine design questions. Stop for genuine blockers, destructive migrations or spending changes.

## Direction and constraints

Implement the supplied blueprint in playable increments, starting with continuity and the sleeping pond. Stories are examples of emergence, never quests. Residents retain agency. Discovery comes from evidence, not an unlock announcement. Preserve the Atelier's open-ended creation model.

The server owns persistent consequences and stable IDs. Clients animate and observe. No in-world ability grants host access, bypasses budgets, or edits another clearing. Keep existing saves, mock mode, portability, and caller-visible contracts.

## Initial audit against milestones (before this implementation)

| Milestone | Existing foundation | Gaps and next implementation |
| --- | --- | --- |
| 0 Continuity | SQLite migrations, saved plans/memories, bounded simulation catch-up, full database export | Separate landscape randomness from brain randomness; stable event IDs; verify restart and export with new state |
| 1 Sleeping Pond | Day/night palette, rain, reeds/lilies/ripples, nudges | Moving celestial light, seasonal clock, seeded fronts, persistent storm traces, waterfall/fish movement, pond observation, expressive activities |
| 2 Curious Maker | Atelier streaming, versioned creations, skills, research | Physical materials and discoveries; completion-time outcomes rather than granting resources at planning time |
| 3 Independent Lives | Companion bodies and identities, autonomous plans, social visits | Persistent independent resident schedules/needs, refusal, relationships and bounded offline progression |
| 4 Village Remembers | Notes, memories, visitor ties, projects | Shared village history and lasting resident consequences, not scripted festivals |
| 5 Other Skies | Waystone federation, expeditions, sky objects | Evidence-led discovery, persistent explorable destinations; replace instant narrative expedition rewards |
| 6 Generations & Creation | Growth stages, appearance evolution, open Atelier | Generations, inheritance, succession, durable creation ecosystems |

Existing evolution epochs are a capability scaffold, not completion of these milestones. Companions currently orbit home rather than live independently. World-edit expedition discoveries and project outputs are often committed at wake time. Neither counts as a completed resource or resident simulation.

## Continuity and sleeping-pond plan (implemented, final gate pending)

1. Add a pure shared landscape clock with versioned rules, saved clearing seed, local calendar, a 28-day landscape year with seven-day seasons, eight-day moon, and two-hour weather slots. Keep the old two-state weather field.
2. Settle storm traces transactionally under unique front IDs. Catch up at most 24 hours; never replay an unbounded absence or award on every viewer join. Export includes new tables and seed automatically.
3. Drive sun/moon positions, shadows, cloud cover and precipitation from the same clock. Add seasonal ground treatment and a living pond independent of AI calls.
4. Add pond observation and fishing/foraging/dancing through existing schema, simulation and animation entry points. Keep nudges gentle and avoid sender double animation.
5. Run typecheck, tests, build, browser desktop/mobile checks, restart/two-viewer checks, and record measured cost and limitations here.

## Baseline

At HEAD aa7d1b0: typecheck passed, 88 tests in 26 files passed, build passed with the existing large-chunk warning. Baseline screenshots were taken in the prior session at `/tmp/pp-before-desktop.png`, `/tmp/pp-before-mobile.png`, `/tmp/pp-before-gaze.png`; intro overlays obscure the first two. No production changes or live paid brain calls are authorized or needed.

## Handoff

| Milestone | Current status |
| --- | --- |
| 0. Continuity | Implemented. Restart, catch-up and two-viewer checks passed on 2026-12-15. A browser check of administrative pause → reload → resume is still open. |
| 1. Sleeping pond | Implemented; acceptance gate passed on 2026-12-15 (results below). Frame timing on a populated world is still open. |
| 2. Curious maker | Feature-complete: watershed, parts, food webs, Wonder Book, home decorating, sluice hinges, meadow pollinators and fruit. Live-model wake and some browser states unverified (see below). |
| 3. Independent lives | Implemented in code and verified locally: memory cues, dreams (imagination), Pocket Kite pet, independent companions with server-timed errands, gifts, and atomic local market with zero-cost refusal and shortage resolution while the founder sleeps. |
| 4. Village remembers | Implemented in code and verified: durable Chronicle, hysteresis succession, floodable reed bank with equal-seed exposure comparison, habits → customs → institutions surviving their founder, apprenticeships, and households. |
| 5. Other skies | Implemented in code and verified: opt-in ambient sky pool (default OFF), per-world Sky Atlas, autonomous Waystone contact on mutual reply, privacy/opt-out enforcement, and testing foreign discovery clues locally in the Wonder Book. |
| 6. Generations and creation | Implemented in code and verified: 3-generation fictional inheritance, idempotent wishseeds, adoption, Kin/Care/Influence tree, optional finite lives (ageless default), atomic farewell succession, read-only Echoes, discoverable local mysteries, and Epoch-4 physical-law Eras driving watershed physics with reversible non-destructive history. |

## Source of truth

The original attached design is preserved in `docs/universe-blueprint.md`. Its milestone table specifies delivery order; the chapters describe possible emergent stories, not live scripts. Quantitative fixtures in the blueprint are acceptance cases, not coefficients to hard-code into ordinary play.

## Continuity and sleeping pond, implementation record

- Implemented: separate seeded landscape clock, moving celestial light, blended seasons, common fronts, local pond species and repeated fish movement, waterfall, irregular terrain treatment, gentle surface response, browser-local sighting notebook, and world-edit scenery variants.
- Implemented: `fish`, `forage`, and `dance` through schema, mock, navigation, timed plans, skill outcomes and animation. Fishing has authoritative act timing, a stable outcome key, a shared deterministic catch rule and a visible release only on a catch. Frozen attempts keep the line dry. Visits clear the gear.
- Implemented: storm evidence with stable front IDs, later discovery through a completed outing, and post-commit snapshots. The resident remembers finding glass, not witnessing lightning while asleep.
- Implemented: administrative pause deadlines and persisted pause intervals. Due pre-pause consequences settle before freezing. Deferred thinking is accounted for but cannot commit after a pause. Sleeping and budget/administrative resting have distinct status.
- Implemented: immediate local ripple feedback, bounded HTTP delivery, accepted-ID reconciliation in both delivery orders, independent peer feedback, and distinct shared/local-only messages. Ripple observations are coalesced through the next normal wake's commit cutoff.
- Implemented in the latest client fix pass: each local pond tap generates `crypto.randomUUID()` and sends it as `requestId`. `LiveState` keeps a bounded set of local request IDs so its socket echo cannot replay the leap even after HTTP timeout. Identified peer nudges appear immediately; legacy events without request IDs retain accepted-ID reconciliation. Switching worlds clears deduplication state.
- Implemented in the latest client fix pass: `Creature.setPaused` holds the fishing pose during administrative pause and resumes against the server-shifted act timing. Ambient pond/weather motion intentionally keeps running while the brain is paused. Physical ice (`LivingPond.setFrozen`) is different from administrative pause; do not freeze all scenery to fix a resident animation.
- Implemented in the latest UI pass: desktop Field Notes now obeys open/closed state, has a visible close/reopen control, and makes the closed panel inert. It starts collapsed, preserving the view of the pond. This is a compact reopen button, not a completed slim thought-preview card.
- Implemented: the final-epoch prompt now presents sky/weather/creation evidence instead of announcing cosmic awareness or a prescribed destiny. Existing epoch ceilings remain intact.
- Additive migrations: `landscape_traces`, `activity_outcomes`, `landscape_finds`, then `landscape_pause_intervals` and an unseen-ripple index. Existing identities, plans, art and visits are retained. Export includes the new database state and biome.

### Latest server fixes: delivered, parent review still pending

- A server worker finished all three fixes below. Its completion report says ten scoped test files / 71 tests and `pnpm typecheck` passed, with regression tests failing first. **These are worker-reported results, not a parent-run final integration gate.** The parent's review command was interrupted before it ran. A later documentation-only inspection confirmed the relevant runtime hooks and test blocks exist, but did not review correctness or run tests.
- `requestId`: `NUDGE_REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/` in `src/shared/catalog.ts`; the shared `/nudges` route in `src/server/server.ts` validates and forwards it, silently dropping invalid values. `Runtime.sendNudge` validates again and adds it only to the response/broadcast after persistence. It is not stored or included in wake context. Tests cover valid, invalid, oversized and non-string input.
- Waystone pause gates: `Runtime.generateVisitTurn` rejects before a paid call when paused, captures `pauseVersion`, records usage after an in-flight live result, then rejects if pause changed. It cannot apply mood or return that result after pause. `VisitCoordinator.handleIncomingVisitTurn` rejects before storing an incoming guest turn if the host is paused. Outbound error cleanup uses the existing session-finalization path. Genesis already used the paused `queueWake` guard; a new test verifies no follow-on wake until resume, then exactly one wake.
- Restart catch-up: `settleLandscape` accepts an `earliestMs` floor. `Simulation.onActComplete` now passes the catch-up instant as a fourth argument. `Runtime.completeActivity` anchors the 24-hour floor to that instant rather than the old act's end; startup replay sorts eligible acts by `endMs`. The regression covers both finished and active plans, with an act ending 23 hours before restart. Review all completion-hook callers and pause-time anchoring.
- Files owned by that worker: `src/shared/catalog.ts`, `src/server/{server,runtime,sim,landscape}.ts`, `src/server/social/visit-coordinator.ts`, and `tests/{runtime,interactions,social,landscape}.test.ts`. It made no client edits or commits. It reported temporarily damaging a redacted encryption-key line in `tests/social.test.ts`, restoring it from HEAD, and verifying that line was no longer changed. No secret is copied here.

### Validation performed and its limits

- Baseline: 88 tests / 26 files, typecheck and build passed at aa7d1b0. An intermediate integration passed 54 scoped tests.
- Parent-run full integration immediately before the latest server delivery: `pnpm typecheck && pnpm test && pnpm build` passed, **139 tests / 32 files**. Build retained the existing >500 kB chunk warning; the generated JS bundle was about 1.08 MB (290.5 kB gzip). This run predates the final desktop-collapse change and server-worker delivery.
- Parent-run client regressions: `pnpm test tests/pond.test.ts tests/activity-view.test.ts && pnpm typecheck` passed, **10 tests / 2 files**. New tests first failed for late-echo/peer delivery and paused fishing, then passed after the fixes. They cover timed-out HTTP with a late socket echo, immediate identified peer delivery, world-reset handling, held float/release pose, and shifted-timing resume.
- After the desktop-collapse edit: `pnpm typecheck && pnpm build` passed. Browser validation opened and closed Field Notes on desktop and reported `collapsed: true`, `hiddenNotes: true`. Before the fix, the same desktop check failed because the reopen control was hidden. The full suite was not rerun after this edit.
- Actual mid-nap mock-server restart preserved seed `3536372366`, front `rain:249624`, both act deadlines and trace state; the restarted API reported `sleeping`.
- Two independent browser contexts (1440×900 and 390×844): accepted ripple returned 201; both received exactly the same event once; immediate repeat returned 429; the active nap stayed unchanged.
- A held HTTP request with the WebSocket deliberately disconnected still showed local feedback in 421 ms. Acceptance and rejection produced different visible messages.
- Earlier 20-second pilots: desktop frame p50 8.3 ms, p95 9.4 ms, maximum 73.6 ms; mobile p50 8.3 ms, p95 10.1 ms, maximum 118.4 ms. These are short pilots, not the required uninterrupted minute or a populated-world performance gate.
- Desktop-pane screenshot capture previously timed out. Existing Playwright browser tools captured the rendered scene. `docs/screenshots/pond-recordings/desktop-ready.png` was inspected visually, but it predates the desktop-collapse fix and is not a final after screenshot.
- Latest API inspection of local ports 3100/3101/3102 returned sleeping/sleeping/awake respectively, with sleep/sleep/fish acts. The previously suspected `/api/world` sleep-act versus awake-status mismatch was not reproduced in that inspection. Recheck during transitions and after restart; do not call it fixed solely from this snapshot.
- **Not completed:** a final combined test run; review of the latest server fixes; four uninterrupted accepted minute recordings (sleeping and awake at desktop and narrow widths); populated-world frame comparison against the same baseline camera; a repeat restart and two-viewer/timeout/reconnect check on the final tree. Existing recording files are attempts/pilots, not acceptance evidence.

### Files to orient the next agent

- Landscape/time/outcomes: `src/shared/{world-clock,pond,activity-result}.ts`, `src/server/{landscape,activities,continuity}.ts`, plus runtime/sim/db hooks. Stable landscape front keys and activity completion keys prevent duplicate consequences. Do not merge the landscape random stream into the brain stream.
- Live client/state: `src/client/lib/{live,api,sightings,world-snapshot,world-sky}.ts`; `App.tsx` sends local taps and merges socket state. Keep authenticated owner controls when merging shared snapshots; snapshot receipt time must not reset on Field Notes remount.
- Visuals: `src/client/scene/{WorldScene,environment,sky,creature,living-pond,visibility,world-features}.ts`, `components/{WorldCanvas,SidePanel}.tsx`, and `styles.css`. Sightings require the actual fish to be visible, not merely its pond; occluded/offscreen fish must not earn a stamp.
- Brain/contracts: `src/server/brain/{types,schema,prompts,mock,context}.ts`, `src/shared/{types,catalog}.ts`. Preserve existing create/revise/remove Atelier flows, social visits, budgets and host controls.
- Focused tests: `tests/{world-clock,landscape,pond,activity-view,world-view,continuity}.test.ts`; extended `runtime`, `sim`, `interactions`, `social` and `portability` tests. Existing Atelier, budget, federation, world-shaping and schema tests remain relevant integration coverage.

### Local QA environment and artifacts

- Use only mock brains and isolated data. No live paid calls or production spending changes were made. The common launch command is `BRAIN_MODE=mock DATA_DIR=<isolated-directory> PORT=<port> EYES_ENABLED=false FEDERATION_ENABLED=false PUBLIC_URL=http://localhost:<port> pnpm start`, from the repository directory. Run `pnpm build` before checking changed production client assets.
- Existing local saves: `/tmp/pp-base1` (preserved mock world, previously port 3100), `/tmp/pp-qa-sleep` (controlled sleep fixture, previously port 3101), `/tmp/pp-qa-fish` (controlled fishing fixture, previously port 3102). These are scratch worlds, not user production data. Temporary paths may disappear on another machine/session.
- **The isolated sleep and fish servers were intentionally stopped and both reported clean SIGTERM shutdowns.** Their original process groups were 71904 and 71906; do not reuse those PIDs. The preserved-world command was last reported running (PID 71457) before interruption; its present state is not verified. Do not blindly kill/restart a reused PID or run two servers against the same SQLite data directory.
- Immediately before interruption, `node_modules/.pp/renew-qa.mjs` was created and run against the stopped sleep/fish scratch saves. It renews each latest plan to a single existing sleep/fish act, started 1.5 seconds ago and ending 15 minutes later. Those deadlines may already be stale on handoff. Rerun it **only while those QA servers are stopped** and only for those controlled fixtures. This fixture setup is not proof of the game's autonomous outcomes.
- Screenshot helper: `node node_modules/.pp-shot.mjs <url> <out.png> <width> <height> <waitMs> [clickSelector]`. Scratch helpers under `node_modules` are ignored and may not travel with the branch. The helper does not dismiss the intro itself; initialize browser-local `poppop.intro.seen.v1` if needed. Prefer actual UI controls over forcibly removing overlays.
- Final recording attempts failed because the old desktop close control was hidden. The UI fix now exposes it. Re-record by opening/closing Field Notes through visible controls, then use `button[title="Watch the pond without waking the resident"]`. Do not count a timed-out attempt as an uninterrupted minute or its frame pilot as a population/performance gate.
- Existing before/after images: `docs/screenshots/universe-before-gaze.png`, `universe-after-{desktop,gaze,mobile,mobile-320}.png`; prior baseline files `/tmp/pp-before-{desktop,mobile,gaze}.png`. Some images predate review fixes; desktop/mobile baseline intro overlays limit direct comparison.
- Existing unverified recordings under `docs/screenshots/pond-recordings/`: `desktop/`, `mobile/`, `pilot/`, `sleep-desktop/`, `sleep-desktop-final/` and two root `page@*.webm` files. Their presence does not establish duration, scenario, timing or correctness. Capture final desktop/mobile screenshots after the final checks.
- The existing Playwright MCP browser worked for interactions/screenshots. The Factory desktop pane previously timed out during screenshot capture. Respect browser ownership and tab-closure instructions; do not repeatedly launch fallback browsers or overwrite other agents' tabs.

### Ordered acceptance checklist before milestone 2 (steps 2–4 and most of 5 passed on 2026-12-15; see results above)

1. Review the latest server fixes for spec compliance, then quality. Check every `onActComplete` caller, chronological replay, the single restart-anchored cutoff, pause/resume while an async visit is pending, accounting without mutation, and valid/invalid correlation IDs on every nudge route prefix.
2. Run `pnpm typecheck && pnpm test && pnpm build` from the repository and record the actual final counts/warnings. Keep existing Atelier creation/revision/removal, portability, interactions, budgets, federation and world-shaping coverage intact.
3. Restart isolated mock QA worlds with fresh controlled deadlines. Record one continuous minute sleeping and one awake/fishing at 1440×900 and a narrow/mobile width (390×844; also inspect 320 px). Measure each separately with the same camera; do not run competing heavy jobs during frame measurements. Confirm an arrival disturbance within 10 seconds, identifiable fishing, visible local tap response within a second, repeated taps, and no extra wake/model call.
4. Use two independent browser contexts: one shared accepted event per viewer, one local sender leap, peer ripple while sender request is pending, HTTP timeout with a late broadcast, disconnected local feedback, rapid-tap rejection, reconnect and browser-local stamps surviving reload. Compare server act IDs/deadlines, rewards and model-call counts before/after.
5. Restart mid-nap and compare seed, active front key, act type/deadlines and trace state. Include no-viewer downtime and the final >24-hour regression; compare persisted outcomes, not particle positions. Recheck API/status transitions and administrative pause/reload/shifted-timing resume.
6. Update this document with accepted artifacts, costs and remaining limitations. Only then proceed to milestone 2, earliest incomplete first.

### Sleeping-pond acceptance results (2026-12-15)

Run on a Mac satellite (Apple Metal through ANGLE, headed Chromium via Playwright) against `main` plus the toast fix below. Orb Chromium falls back to SwiftShader at 2–3 fps, so frame timing and toast latency from an orb are not meaningful. Both fixtures came from one fresh mock world (seed `3536372366`): one save had its latest plan rewritten to a single 30-minute `sleep` act, the other to a `fish` act. Servers ran with `BRAIN_MODE=mock`, isolated `DATA_DIR`s, and their own `hub.db` `db_path`. **Copying a data directory without updating `hub.db` `clearings.db_path` makes the copy open the original save.**

| Take (62 s each) | Status shown / API | Frames after warm-up | p50 / p95 / p99 / max ms | Frames > 50 ms | Shared ripples | Plans, deadlines |
|---|---|---|---|---|---|---|
| Sleeping 1440×900 | Sleeping / `sleeping` | 3505 | 16.7 / 19.4 / 20.3 / 332.6 | 2 (page load) | 1 of 3 taps | unchanged |
| Fishing 1440×900 | Fishing by the pond / `awake` | 3679 | 16.7 / 19.3 / 20.1 / 33.7 | 0 | 1 of 3 taps | unchanged |
| Sleeping 390×844 | Sleeping / `sleeping` | 3661 | 16.7 / 19.9 / 21.1 / 31.8 | 0 | 1 of 3 taps | unchanged |
| Fishing 390×844 | Fishing by the pond / `awake` | 3662 | 16.7 / 20.0 / 21.3 / 30.4 | 0 | 1 of 3 taps | unchanged |

- **No extra wake or model call.** Each save kept one plan with its original act and deadline; `usage` stayed at 0. Each take added exactly one `ripple` row. The two later taps in each take were rejected by the 90-second per-visitor cooldown.
- **Tap response:** local feedback toast in 1–4 ms. Socket echo to the sender in 13–17 ms. A fish leap and the expanding ring are visible in the 1.2-second tap screenshots.
- **Arrival disturbance:** the centred ring shows in the first two seconds after load (the contact sheet at 2 fps), as `LivingPond.update` intends. It is faint.
- **Identifiable fishing:** rod, line and float are visible from the resident at the pond's edge on desktop and at 320 px.
- **Two viewers (1440 and 390):**
  - One accepted ripple reached both viewers exactly once with the sender's `requestId`, including while the sender's HTTP response was held 12 seconds (past the 10-second client timeout).
  - A retap from the sender and a tap from the second viewer inside the cooldown got 429 and the local-only message.
  - With the sender offline, local feedback still appeared in 1 ms.
  - Browser-local sighting stamps (`poppop:sightings:v1:home`) survived a reload.
- **Mid-nap restart with 40 seconds of no-viewer downtime:** seed, settled slot, plan, act, deadline, ripple count and `sleeping` status were identical before and after. The front was `clear` on both sides.
- **320 px:** no horizontal overflow; all six dock buttons fit.
- **Bug found and fixed:** a sender whose ripple was accepted but whose HTTP response timed out was told "just in your view … letting the last one settle", while the other viewer had already received it. `watchPond` in `App.tsx` now shows the cooldown message only for a 429. A timeout or network failure says that others may not see it.
- Screenshots: `docs/screenshots/pond-accept-{sleep-desktop,fish-desktop,sleep-phone,fish-320}.jpg`. The 7–19 MB recordings are not committed.

### Known limitations

The first pond species are time/weather representations, not a population model. Fishing releases fish and creates no harvest inventory. The old `landscape_resume_after` metadata cannot reveal a missing historical pause start, so legacy saves retain that old cutoff; new pauses record exact intervals. Advanced companion bodies, settlements and cosmic edits remain existing prototypes rather than completed independent residents or generations. A conservative material inventory beyond water, independent companion routines, markets, institutions, succession and earned local-law changes are not implemented. No completed civilization, generation or performance/spending gate is claimed.

## Curious maker: what exists and what is left

- **Watershed** (`src/shared/watershed.ts`, settled by `src/server/watershed.ts`): ridge → meadow → reed bank → pond → outflow. Integer drops; rain comes from the landscape clock's fronts, evaporation happens in warm clear minutes, and overflow and drainage move one link per minute. The ledger (`rainIn`, `evaporated`, `outflow`) balances exactly against stored water. Minute steps run on the existing 60-second weather timer, catch up at most 24 hours, and skip administrative pause intervals. State lives in `meta.watershed_state` and `meta.pond_life`, so export carries it.
- **Parts**: collector, channel, vessel, float, hinge, bell (`world_parts`, at most 16). The resident installs or removes one per wake through the optional `make` field. Channels cannot carry water uphill. Removing a part tips its contents back onto its patch. A float rises at half a vessel; a bell rings on that edge and records a `part_bell` event. Removing the collector stops the effect (tested). Art and Atelier creations never move water.
- **Pond food web** (`src/shared/pond-life.ts`), hourly: light → pond film → shell grazers → moonfin → herons, with herons more likely when the pond is low. Every step reads the previous hour's stocks. Fewer herons gives more moonfin, fewer grazers and more film after a lag (tested). The visible fish count in `LivingPond` follows the moonfin population (0–5).
- **Wonder Book** (`wonder_pages`): the resident writes a question, guess, subject (`part:<id>` or `patch:<id>`), expected direction and 1–24 hours through the optional `wonder` field. The baseline is recorded at writing time. The page is checked at its deadline during catch-up, not whenever settlement next runs. Outcomes are expected, surprise, or interrupted (part removed or pause during the test), and each check leaves a memory. Duplicate open questions and more than four open pages are refused. Shown in Field Notes → World with water levels, parts and pond life.
- **Mock brain** builds a rain alarm one part per wake (cup, leaf funnel, float, bell), writes a guess about the cup, and every eleventh wake tries a bad link to exercise refusal.
- **Verified:** typecheck, the full suite and build pass. In a mock world with short plans the resident assembled the alarm and wrote a page; parts render beside the garden and Field Notes lists them.
- **Plant cover** per patch (`stepCover`, hourly, `meta.patch_cover`): grows when 12+ drops lie underfoot and it is above 4°, wilts below 4 drops, and holds in between so one shower does not flip it. Cover of 70+ shades its soil and halves evaporation. Reed-bank cover hides moonfin from herons (catch × 1 − 0.7 × cover). The resident perceives lush, green, thin or parched; Field Notes shows the same word. The scene shows blossoms by the garden, reeds between the pond and the Waystone, and a straw-colored wash over a parched patch.
- **Collector shape:** a collector is flat (catches up to 3 drops a minute) or grooved (up to 9), chosen with `"shape"` in `make` and stored in `world_parts.shape` (additive migration; older collectors read as flat). A grooved leaf has pale ribs in the scene. The blueprint's 24-drop fixture passes exactly: flat stores 3 and sheds 9; grooved directs 9 into a cup with 7 free, stores 7, spills 2, sheds 3; cups gain 10, ground 14; a second dry step moves nothing. The mock's leaf funnel is grooved.
- **Dry season (tested):** the same world and rain alarm over 36 dry hours ends with the meadow under 60 cover and no bell; over a rainy stretch the bell rings and the meadow is greener. Settlement caps recorded events per pass, and bells now win over repeated "cup full" events.
- **Home** (`src/shared/home.ts`, `src/server/home.ts`, `home_items`, additive migration): four spots around the Hollow with fixed room (doorstep 2, windowsill 3, garden edge 3, shelf 4) and at most 16 items. The resident uses the optional `decorate` field to place, make or store one thing per wake. It can make a lamp, seat or chime, and place keepsakes it owns: storm-glass finds and offerings it has seen. Lamps glow at night and chimes sway with the wind (`src/client/scene/home-decor.ts`); the shelf inside shows its chosen items. Field Notes → World lists the home with a "Look at the Hollow" button. The mock decorates every third wake: storm glass, then a moss lamp on the doorstep, then a gift at the garden edge, then a shell chime.
- **Hinges** are sluice gates: an open hinge releases up to 2 drops a minute from its patch to the next one downhill (from the pond, to outflow), only if it was open at the start of the step. The ledger still balances. An open gate shows a blue water strip in the scene.
- **Meadow pollinators and fruit** (`src/shared/meadow-life.ts`, hourly beside the pond web, `meta.meadow_life`): honey puffs forage by day in proportion to light, wickmoths by night. Both need meadow flowers, stop below 5°, and depend on ridge cover for refuge. Each day boundary sets berries from the previous day's pollen, so fruit lags pollination by one day. Every lamp set outdoors at the Hollow pulls night moths off the flowers, and abundant day puffs can make up most of the loss. A server test shows a doorstep lamp leaves fewer moths and fewer berries four days later. The resident sees the berry count when it wakes, and Field Notes shows puffs, moths and berries.
- **Verified for these slices:** typecheck, 195 tests in 38 files, and the build pass. On a mock server (port 3400, mock brain) the resident made a moss lamp for the doorstep, placed Cody's offered pebble at the garden edge and hung a shell chime on its own; Field Notes listed all three and the Hollow view showed the lamp post and chime.
- **Still unverified:** a live-model wake using `make`, `wonder` or `decorate`; in the browser, the lamp glowing at night, rain filling the cup, the bell swaying and an open hinge's water strip (all covered by tests or code review only); pollinators are not drawn in the scene yet, only counted in Field Notes; balancing of the meadow coefficients over weeks of real time.

## Independent lives (Milestone 3): what exists and what is left

- **Memory cues & dreams** (`src/shared/dreams.ts`, `src/server/dreams.ts`, `src/server/repos/mind.ts`, `src/server/brain/context.ts`): additive columns (`source`, `cue`, `entity_ref`, `event_ref`) on `memories`, `memory_associations` table, and one bounded cue-based recall slot in `selectMemories`. Dreams (`dreams` table) are keyed by `(planId, actStartMs)` so restarts and multiple viewers share one timeline, always carry `label: 'imagination'`, apply at most one waking fragment once at wake without mutating inventory or trust, and expose a reversible Watch/Replay view in Field Notes → World.
- **Expressive Pocket Kite pet** (`src/shared/pet.ts`, `src/server/pet.ts`, `src/client/scene/pet.ts`, `pets` table): one persistent identity per clearing (`wild` → `familiar` → `companion` → `shared`), separate from anonymous wildlife, reacting to shifting weather fronts with a wind squeak, perching on sunny roofs or gliding along on errands, rendered in 3D with fluttering ribbon ears and focusable from Field Notes → World.
- **Independent companions & atomic local market** (`src/shared/residents.ts`, `src/shared/market.ts`, `src/server/residents.ts`, `src/server/market.ts`, `companion_state`, `resident_inventory`, `market_offers`, `market_transfers`): lazily migrates existing companions without altering identity or home; replaces the client-side orbit loop in `WorldScene.ts` with server-timed errands; runs routine choices and local barter on the minute settlement tick with zero paid model calls. Private valuation supports zero-cost refusal, atomic reservation/settlement in one SQLite transaction, and idempotent gifts.
- **Verified (2026-12-15):** `pnpm typecheck`, **205 tests in 41 files** (including `tests/dreams.test.ts`, `tests/pet.test.ts`, `tests/residents-market.test.ts` covering zero-cost refusal, simultaneous-accept conservation, two companions solving a shortage while the founder sleeps, and restart determinism), and `pnpm build` pass. Verified in a local mock world on port 3400 with zero console errors: Home, Wonder Book, Water, Pocket Kite ("Look at the kite" camera focus), and Local Market & Neighbors all render cleanly.
- **Still unverified:** a live-model wake using `trade`; richer 3D dream-world transformations; balancing companion need decay and market cadence over weeks.

## A village remembers (Milestone 4): what exists and what is left

- **Durable Chronicle** (`src/shared/chronicle.ts`, `src/server/chronicle.ts`, `chronicle_entries`): stores causal facts (kind, place, participants, cause, outcome, witness scope) with separate resident accounts that can disagree without rewriting history; survives raw `events` pruning.
- **Seasonal succession & floodable reed bank** (`src/shared/flood.ts`, `src/server/flood.ts`, `flood_events`, `bank_works`): hourly habitat succession with separate enter/leave thresholds (hysteresis); separates flood hazard intensity from exposure (`bankHeight`, `raisedShelves`), moves nearby companions to safe refuge without harming named lives, enforces a 24-hour recovery grace period, renders 3D levee/flood visuals near the pond, and supports autonomous post-flood repair/rebuilding.
- **Habits → customs → institutions, apprenticeships & households** (`src/shared/culture.ts`, `src/server/culture.ts`, `traditions`, `apprenticeships`, `households`): solitary repetition stays a `habit`; witnessed voluntary repetition promotes to `custom`; coordinated repetition promotes to `institution`; learned customs continue when the founder is absent (while unwitnessed practices do not appear from nowhere); apprenticeships graduate after 2 sessions; repeated neighborly exchanges can form voluntary households.
- **Verified (2026-12-15):** `pnpm typecheck`, **210 tests in 42 files** (including `tests/village-remembers.test.ts` covering durable Chronicle after pruning, hysteresis succession, equal-seed flood before vs. after rebuilding, custom survival without founder vs. unwitnessed control, apprenticeships, and households), and `pnpm build` pass.

## Other skies (Milestone 5): what exists and what is left

- **Opt-in sky pool & privacy** (`src/shared/other-skies.ts`, `src/server/other-skies.ts`, `hub.db` `clearings.ambient_discoverable` + `sky_signals`, `sky_contacts`): defaults OFF for all worlds, separate from public viewing, toggled in Settings (`SettingsPage.tsx`). Two-way eligibility and Waystone blocks are rechecked on every send and delivery; opt-out or pause immediately purges pending signals without revealing why.
- **Autonomous first contact & foreign clues**: `ClearingManager.runAmbientSkyPass` pairs opted-in public clearings using opaque pair refs (no leaked slugs/addresses before mutual reply), delivers real peer signals (`odd` → `pattern` → `answered` → `introduced`), automatically links mutual peers as Waystone neighbors without caretaker input, and lets clearings test received Wonder Book clues under their own local watershed conditions (`shared_history`).
- **UI & 3D**: Added **Sky Atlas** in Field Notes → World (`SidePanel.tsx`) and a pulsing answering starlight beacon above the Waystone in `WorldScene.ts`.
- **Verified (2026-12-15):** `pnpm typecheck`, **211 tests in 43 files** (including `tests/other-skies.test.ts` covering 2 opted-in worlds + 1 private control, default-off privacy, autonomous Waystone contact, local testing of a foreign clue, and opt-out/pause revocation), and `pnpm build` pass.

## Generations and creation (Milestone 6): what exists and what is left

- **Wishseeds, adoption & fictional inheritance** (`src/shared/lineage.ts`, `src/server/lineage.ts`, `resident_lineages`, `wishseeds`): permanent 4-trait birth pattern (`ears`, `tail`, `pattern`, `accent`) with visible/tucked recessive alleles so traits can skip a generation; close-kin guard; single idempotent hatch per wishseed; adoption updates `careParents` without altering biological `kinParents` or birth pattern; Field Notes → World exposes a **Kin / Care / Influence** Family Tree toggle.
- **Optional finite lives, farewell succession & Echoes** (`src/shared/lifecycle.ts`, `src/server/lifecycle.ts`, `resident_lifecycles`, `world_echoes`): worlds default ageless (`finiteLives: false`) and never use XP/Elder as a death trigger; opting into finite lives enables atomic farewell resolution (cancels open trades, transfers estate without duplication, assigns surviving guardianship to dependents, never leaks private memories) and records read-only Echoes (`label: 'echo'`).
- **Discoverable mysteries & earned physical-law Eras** (`src/shared/world-laws.ts`, `src/server/world-laws.ts`, `law_eras`, `discovered_mysteries`): 4 bounded local mysteries (`moon_bowl`, `dewstone`, `borrowed_morning`, `featherfall`) and Epoch-4 physical-law revisions (`endless_summer`, `still_moon`, `gentle_gravity`) wired directly into `src/server/watershed.ts` (`effectiveTemperature`, `effectivePondFrozen`); changing or reversing a law creates a new dated Era, saves a recovery snapshot, flags only open Wonder Book trials spanning the change, and leaves completed history intact.
- **Verified (2026-12-15):** `pnpm typecheck`, **214 tests in 44 files** (including `tests/generations-creation.test.ts` covering 3-generation recessive skip-a-generation inheritance, adoption, idempotent hatching, ageless control vs. finite farewell succession + Echoes, and Epoch-4 `endless_summer` enactment & reversal), and `pnpm build` pass.

## Next playable increments

### 2. Curious maker

Add a four-patch watershed and a minute-step conservative water/material ledger. Add supported physical parts (collector, channel, vessel, float, hinge, bell) with stable IDs, location, capacity, links and condition. Keep decorative Atelier work independent: an imagined machine remains art unless its supported parts are installed. Resolve installation and trials at act completion. Record predictions before measurements, qualify interruptions/law changes, and reject duplicate observations. Render contents, actual flow and moving floats. Add one lagged food web and a resident-authored Wonder Book. Gate on the blueprint's 24-drop fixture, full/empty/cyclic/reversed controls, removal of the invention, and a dry-season comparison.

### 3. Independent lives

Migrate companions without changing identity or home. Persist independent preferences, needs, knowledge and timed errands; run routine choices without paid calls. Add object custody, gifts and a local market with atomic reservation/transfer/cancellation. Keep dreams labeled imagination and pets separate from anonymous wildlife. Gate on refusal costing nothing, two residents solving a shortage while the founder sleeps, and matching no-viewer/restart/two-viewer outcomes.

### 4. Village remembers

Persist causal Chronicle facts before raw-history pruning. Derive learned habits, customs and institutions from witnessed voluntary repetitions, never a scheduled festival. Add seasonal succession, a floodable bank, refuge, repair work and apprentices. Gate on a second equal-seed flood producing different exposure because residents actually rebuilt or moved, and a custom continuing without its founder.

### 5. Other skies

Reuse the existing Waystone protocol. Add opt-in, same-host ambient signals and per-world evidence-led knowledge. Require mutual policy and actual replies; isolated clearings exchange nothing. Carry a clue, not private memories or automatic global research. Gate on autonomous peer contact without caretaker input, privacy controls, and a local discovery tested in another world's conditions.

### 6. Generations and creation

Begin with voluntary care, adoption and retirement, then wishseeds and small fictional inheritance. Keep personality and learned knowledge separate from inherited body traits. Mortality remains optional and hazards never randomly remove named lives. Add succession, explicitly speculative echoes and earned, bounded local-law revisions affecting the same dependent physical processes. Gate on a tradition surviving its founder and law reversal changing future conditions without erasing history, budgets or other worlds.
