# PopPop — The Growing World (Evolution Design)

- **Date:** 2026-12-14
- **Status:** In progress (approved direction; increment A implemented, increment B pending)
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
5. **Eyes (pending)** — headless-browser screenshots from Wick's viewpoint / angles, passed to the vision-capable model and shown to visitors.
6. **Core change proposals (pending)** — Wick writes a proposed patch for its own app; automated checks/CI run in an isolated environment; Cody approves deployment. The production app is never self-modified without approval.

## Safety model

- Core app source is read-only to the creature; code-level freedom is inside the sandboxed Atelier.
- Interactive code runs in the visitor's browser only. The parent page never evals creature-authored code.
- 3D spawns are schema-validated shape specs. Builders are bounded: web documents max 48 KB, objects max 36 shapes with position/scale limits, max 40 active creations, one atelier request per wake.
- Research APIs use the server's DeepSeek key. Source reads are path-restricted and cannot read `.env` or arbitrary server files.
- Every Atelier and research call is logged as an event/usage row. Live builder calls count against the same budget guard as wakes.
- Core proposals (later) require an isolated test run and human approval before any merge/deploy.

## Implementation notes

Increment A (this commit): migration 2 (creations, creation_versions, library_entries, proposals, gaze_frames, `creature.skills_json`), repository + growth + research + atelier modules, SSE streaming client, wake schema/prompt/context fields, runtime queue and live WS events, sandboxed render route, client Atelier/growth/library UI, 3D frame/object rendering, tests.
