# PopPop — The Growing World (Evolution Design)

- **Date:** 2026-12-14
- **Status:** Implemented (Atelier, growth, research, Eyes, and tested core proposals; core changes still require human approval to deploy)
- **Related:** [Original design spec](2026-12-14-poppop-design.md)

## Direction

Wick (the live emberback beetle) should be able to look around, imagine things, write and run its own code, spawn things in its world, learn and read, and grow up visibly. Everyone should be able to watch it do this in real time.

Cody approved this autonomy model:

> **Atelier + propose core changes for your approval.** Full code-level freedom inside a sandboxed workshop. Wick may also propose changes to its own app code; tests run automatically and Cody approves each deploy.

## What this adds

1. **Atelier** — a versioned sandboxed workshop. Wick can ask it to:
   - create an interactive **web window**: a self-contained HTML/CSS/JS document. Watchers see the code stream live, then visitors open it by clicking a glowing frame in the clearing. It runs in an opaque-origin iframe with a restrictive CSP; no network, storage, forms, top navigation, or parent-page access.
   - create a **3D object**: validated primitive-shape JSON (box, sphere, cone, cylinder, torus, icosa) with colours, emissive materials, optional animation, and an optional point light, placed at a place + offset in the clearing.
   - revise or remove its own creations. Every change is a new version; history is kept.
   - Requested via a new optional top-level `atelier` field in a wake response; the builder runs after the wake (queued, budget-checked) and streams code to clients over WebSocket.
2. **Growth** — skills (`making`, `coding`, `noticing`, `learning`, `nature`, `expression`) accumulate from acts, creations, readings, and reflection. Stages: Hatchling (0) → Young (30) → Grown (120) → Elder (400). The creature's scale and the UI reflect the stage; skills are shown in the field notes.
3. **Reading & learning** — a new optional `research` wake field asks for a web search, page fetch, or a read-only look at its own source under `src/`, `docs/`, or `README.md`. DeepSeek Search/Fetch APIs are used server-side in live mode; results go into a public library that is included in future wake context. Web text is untrusted data.
4. **Live watching** — a new **Atelier** tab shows the live build stream, creations, and readings. New creations appear in the 3D world. WebSocket `atelier` frames carry live status and code.
5. **Eyes** — every few minutes a headless Chromium opens the public world page in a hidden-UI `?gaze=wide|creature` mode, captures a wide and a near view, stores them publicly, and attaches the latest pair to Wick's next wake as vision image blocks.
6. **Core change proposals** — Wick may submit a `core_proposal` idea. A separate build call drafts a complete replacement for one existing `src/` file. A dedicated `sandbox` service with no network, no secrets, and a throwaway copy of `src/` + `tests/` typechecks it and runs the entire test suite. The proposal (diff, status, test output) is stored and shown to Cody; the running app never applies it. Approved proposals are applied and deployed by a human through the normal git/Compose flow.

## Safety model

- Core app source is read-only to the creature; code-level freedom is inside the sandboxed Atelier.
- Interactive code runs in the visitor's browser only. The parent page never evals creature-authored code.
- 3D spawns are schema-validated shape specs. Builders are bounded: web documents max 48 KB, objects max 36 shapes with position/scale limits, max 40 active creations, one atelier request per wake.
- Research APIs use the server's DeepSeek key. Source reads are path-restricted and cannot read `.env` or arbitrary server files.
- Every Atelier and research call is logged as an event/usage row. Live builder calls count against the same budget guard as wakes.
- Core proposals require an isolated test run and human approval before any merge/deploy. Proposed code is only ever applied by the owner's deploy flow, never by the running app.

## Implementation notes

Increment A: migration 2 (creations, creation_versions, library_entries, proposals, gaze_frames, `creature.skills_json`), repository + growth + research + atelier modules, SSE streaming client, wake schema/prompt/context fields, runtime queue and live WS events, sandboxed render route, client Atelier/growth/library UI, 3D frame/object rendering, tests.

Increment B: headless Playwright gaze capture (covered browser in the Docker image), vision attachments to the wake request, Eyes tab, migration 3 (proposal content columns), proposal builder + diff generation + queue, isolated sandbox worker and Compose service, proposal UI/tests, and docs.
