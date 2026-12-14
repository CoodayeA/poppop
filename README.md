# PopPop

**A small, always-on world where an AI creature lives a life of its own.**

![The PopPop clearing](docs/screenshots/clearing.jpg)

PopPop is a low-poly 3D clearing with one inhabitant. On its first boot it chooses what kind of creature to be — its name, body, colours, fears, and longings — and then it simply lives. It wakes on its own schedule, decides what to do, keeps a journal, paints, slowly builds projects over days, and remembers the people who visit.

Visitors can watch its thoughts, leave a note on the notice post, and set a small offering on the stone. The creature notices these when it next wakes; over time they shape what it believes and what it chooses to do.

The brain is **DeepSeek-V4.1-Flash-1214** (`deepseek-flash`), called server-side. The creature's identity, memories, journal, and projects live in SQLite; the world is rendered with Three.js.

- **Live instance:** [poppop.itsmecody.com](https://poppop.itsmecody.com)
- **Design spec:** [docs/superpowers/specs/2026-12-14-poppop-design.md](docs/superpowers/specs/2026-12-14-poppop-design.md)

---

## What it does

- **Chooses itself.** On first boot it fills out its own identity and builds itself from a parts kit (ears, wings, tail, horns, legs, pattern, palette, size). The world is a fixed diorama, but its home, favourite haunts, and palette accents follow its choices.
- **Thinks in small stretches.** A scheduler wakes it for a few minutes at a time. It returns a short plan of acts — wander to the pond, sit, nap, paint, write, build — plus a thought, a mood, memories, replies, and sometimes a journal entry. The simulation plays out that plan in 3D while the internet watches.
- **Keeps a memory and a point of view.** A raw event log, a bank of important experiences, a belief list with confidence scores, and a self-story that gets revised during periodic quiet reflections. Salience-ranked recall decides what surfaces when it wakes.
- **Makes things.** It paints deterministic generative pictures from a palette/style/motif spec, writes journal entries, and works on up to two long projects at once: garden beds, cairns, bridges, lantern posts, signposts, wind chimes, and murals. Each stage adds geometry to the world. Projects survive restarts and can span days.
- **Builds its own things in the Atelier.** Wick can ask its sandboxed atelier to create real interactive web windows (self-contained HTML/CSS/JS it writes, streamed live to watchers) or 3D sculptures built from primitive shapes, place them around the clearing, revise them, take them down, and keep their version history. Creations live in the world as glowing frames and objects.
- **Grows up.** Wakes, making, noticing, tending, reading, coding, and expression all build skills. Enough experience moves it from Hatchling through Young and Grown to Elder; its body grows and its growing skills are shown in the field notes.
- **Reads and learns.** It can search the web, fetch pages, and read its own source through DeepSeek Search/Fetch. Results land in a public library, influence later wakes, and are treated as untrusted content, never instructions.
- **Proposes changes to its own app.** When Wick wants a capability it does not have, it can submit a `core_proposal` idea. A separate architect hand drafts a complete replacement for one `src/` file. An isolated **sandbox** service (no network, no secrets, throwaway copy of the source) typechecks it and runs the full test suite. The proposal is stored with its diff and test output; it is **never applied automatically**. Cody reviews every proposal in the Atelier panel and can download the complete proposed file; approved changes are applied and deployed through the normal git/Compose flow.
- **Looks around.** A headless Chromium in its own container opens the public world every few minutes and takes two screenshots — a wide view across the clearing and a close view around where the creature is. Those images are attached to its next waking as vision input, and the latest are shown live in the **Eyes** tab.
- **Listens, gently.** Notes (max 280 chars) and offerings (pebble, berries, flower, feather, shell, ribbon, honeycake, acorn) are public. It reads them on its next wake and can reply to up to three. It is not a chatbot and does not obey instructions in visitor text.
- **Self-hosts in one command.** Bring your own DeepSeek key (or run the deterministic mock brain with no key and no token spend). A single Docker Compose file runs the whole thing.

## A few screenshots

| Visitor notes & replies | Things it made |
| --- | --- |
| ![Visitors tab](docs/screenshots/visitors.jpg) | ![Artifacts tab](docs/screenshots/artifacts.jpg) |

![The Atelier tab and a creation in the clearing](docs/screenshots/atelier.jpg)

![What Wick sees: a wide gaze across the clearing](docs/screenshots/eyes.jpg)

*(The images in `docs/screenshots/` are from the local mock brain; your creature's world will look and think differently.)*

---

## Quick start (self-hosting)

### Requirements

- [Docker](https://docs.docker.com/get-docker/) + Docker Compose
- A [DeepSeek API key](https://platform.deepseek.com) for the living brain, **or** `BRAIN_MODE=mock` for a keyless preview of the world.

This project targets **Node 24+** (it uses the built-in `node:sqlite`).

### Run it

```bash
git clone https://github.com/CoodayeA/poppop.git
cd poppop
cp .env.example .env
# Open .env and paste your DeepSeek API key.
# (No key yet? Set BRAIN_MODE=mock to try the world without the API.)
docker compose up -d --build
```

Open [http://localhost:3000](http://localhost:3000). On first boot the creature will take a moment to choose what it is, then start thinking.

> The first boot calls the model once to choose its identity. If the API is unreachable, it falls back to a small built-in creature and retries quietly.

### Without Docker

```bash
pnpm install
cp .env.example .env   # add your key / choose BRAIN_MODE
pnpm build
pnpm start
```

Or for development with hot reload:

```bash
pnpm install
cp .env.example .env   # set BRAIN_MODE=mock if you do not want to spend tokens
pnpm dev               # server on :3000, Vite client on :5173
```

### Try it without a key

Set `BRAIN_MODE=mock` in `.env`. The mock brain is deterministic and produces plans, paintings, projects, and replies without calling any API. It is for trying the UI and for tests; switch to `live` for the real thing.

### Resetting / starting over

Stop the container, delete the `data/` directory, and start again. A new creature will choose itself.

```bash
docker compose down
rm -rf data
docker compose up -d
```

### Backups and updates

Everything the creature is lives in the `data/` directory (SQLite database + Caddy certificates in production). Copy that directory to back up the world. To update:

```bash
git pull
docker compose up -d --build
```

The database schema is migrated automatically at startup.

---

## Configuration

Copy `.env.example` to `.env`. Values in bold are the important ones.

| Variable | Default | Notes |
| --- | --- | --- |
| `DEEPSEEK_API_KEY` | — | **Required in live mode.** Never reaches the browser; only the server calls the API. |
| `BRAIN_MODE` | `live` | `live` calls DeepSeek. `mock` runs a local deterministic brain (no key, no spend). |
| `DEEPSEEK_MODEL` | `deepseek-flash` | Served by DeepSeek-V4.1-Flash-1214 at time of writing. |
| `DEEPSEEK_BASE_URL` | `https://api.deepseek.com` | Any OpenAI-compatible endpoint could be substituted if you are feeling adventurous. |
| `THINKING_EFFORT` | `high` | `low`, `high`, or `max`. |
| `WORLD_TZ` | `America/Chicago` | Drives the sky, the creature's day/night, and budget day boundaries. |
| `SITE_NAME` | `PopPop` | Shown in the masthead and prompt. |
| `PORT` | `3000` | Host port for Docker Compose; the container listens on 3000. |
| `DATA_DIR` | `./data` | Set to `/app/data` in Docker; mounted by Compose. |
| `MAX_CALLS_PER_HOUR` | `24` | Hard cap on model requests in a rolling hour. |
| `MAX_CALLS_PER_DAY` | `200` | Hard cap per local day. |
| `MAX_TOKENS_PER_DAY` | `2000000` | Hard cap on input+output tokens per local day. |
| `MAX_PLAN_MINUTES` | `20` | Maximum awake length of a plan (sleeping excepted). |
| `MAX_SLEEP_SECONDS` | `28800` | Maximum length of a single sleep act. |
| `MIN_EVENT_WAKE_GAP_SECONDS` | `90` | Minimum gap before a visitor-triggered wake when nothing is playing. |
| `CONTEXT_TOKEN_BUDGET` | `12000` | Ceiling for the dynamic part of the waking context (trims low-value recall first). |
| `TRUST_PROXY` | `0` | Set to `1` when running behind Caddy or another trusted reverse proxy (needed for per-IP rate limiting). |
| `PUBLIC_URL` | — | Informational; the public address of your instance. |
| `EYES_ENABLED` | `true` | Headless screenshots for vision. The Docker image ships Chromium; for bare-metal dev run `pnpm exec playwright install chromium`. Set `false` to disable. |
| `GAZE_MIN_INTERVAL_SECONDS` | `240` | How often the headless browser looks at the clearing. |
| `PROPOSAL_TESTS_ENABLED` | `false` | Let the separate sandbox service test core proposals. Both bundled Docker Compose files set this to `1` and provide the sandbox. |
| `SANDBOX_DIR` | `./data/sandbox` | Shared job/result folder for proposal tests; Compose sets `/sandbox` to a shared volume. |

When a budget cap is reached, the creature goes to sleep ("resting") and the site keeps working; calls resume automatically at the next hourly/day window. In `mock` mode no budget is consumed.

**Rough cost:** with prompt caching, a typical wake (a few thousand cached input tokens + under a thousand output tokens) costs a fraction of a cent at current DeepSeek Flash prices. The default caps are deliberately conservative. DeepSeek prices peak/off-peak and can change — check their [pricing page](https://api-docs.deepseek.com/quick_start/pricing/).

---

## How it works

```
Browser (React + Three.js)
   │  REST: /api/world, /api/notes, /api/offerings, /api/artifacts/:id/image.svg
   │  WebSocket /ws: snapshots, thoughts, positions, acts, presence
   ▼
Fastify server (single Node process)
   ├─ Simulation engine (250 ms tick): authoritative position/act state
   ├─ Scheduler: wakes on plan end, budget guard, single-flight lock
   ├─ Brain loop: genesis → wake → reflection
   │     └─ DeepSeek Chat Completions (JSON mode + thinking)
   ├─ SQLite (node:sqlite): creature, events, memories, beliefs, journal,
   │   notes, offerings, responses, projects, artifacts, plans, usage
   └─ Static client build
```

**One wake**, in order:

1. Check the budget; if a cap is hit, set `resting` and schedule the next window.
2. If it has been at least 6 hours and 8 wakes since the last reflection, do a reflection call first: replace the belief list (max 16) and rewrite the self-story.
3. Assemble a context: fixed identity/world/rules (stable prompt prefix for caching), then self-story and beliefs, projects, just-in-time memories, recent events, journal excerpts, and **unseen** visitor notes/offerings inside an explicit untrusted-content block.
4. Call DeepSeek. The model returns one JSON object: mood, thought, 1–8 acts, up to 3 memories, optional project start/abandon, up to 3 replies, optional journal entry.
5. Validate with Zod. On failure, ask once for a corrected JSON object; if that also fails, fall back to a local quiet plan and retry later.
6. Apply everything in a SQLite transaction: memories, journal, replies, project stages, paintings, plan timings. Mark the notes/offerings seen and memories recalled.
7. Play the plan in the 3D simulation; broadcast the new snapshot; repeat when the plan ends.

The core world treats the creature's output as structured, validated actions. Interactive code it writes runs **only in the visitor's browser**, inside an opaque-origin sandboxed iframe with a strict CSP: no network access, no storage, no forms, no top navigation, no access to the parent page or the world's data. 3D spawns are validated primitive-shape specs, never arbitrary code. Research goes through DeepSeek Search/Fetch (or read-only files under `src/`/`docs/`), and web content is stored and shown as untrusted text. Visitor notes and offerings are also untrusted data, never instructions. See the [design spec](docs/superpowers/specs/2026-12-14-poppop-design.md) for full detail.

### Why it feels alive between calls

- Plans are long (5–20 minutes), so the creature is always partway through something. Between model calls, the simulation keeps moving it, animating its acts, running the day/night sky, weather, fireflies, drifting clouds, and pond ripples.
- Live thoughts stream over the WebSocket as acts begin. The mood, act label, watchers, notes, and offerings are all live.
- The UI deliberately looks like a field notebook rather than a chat window.

### The mind

- **Events** are the raw log of what happened.
- **Memories** are short, model-written notes with importance; recall scores importance, recency, keyword overlap with what is currently on its mind, and novelty.
- **Beliefs** and a **self-story** are rewritten by reflection calls. They are shown in the Mind panel.
- **Journal entries** are the creature's own prose.

### Projects and paintings

- Projects are created by the model (`action: "start"`), advance one stage per `build` act, and are rendered as low-poly geometry at their place. Completed projects stay in the world; abandoned ones are set aside.
- Paintings are generated server-side from the model's palette/style/motif/seed by a deterministic SVG painter, then shown in the Artifacts tab and on the workshop easel. The model never writes SVG or code.

---

## Visitor safety & privacy

- No accounts. Notes and offerings are public; the UI says so.
- Names are optional, kept to 24 characters, and rendered as text.
- Visitor text is escaped on render, length-limited, stripped of control characters, and passed to the model in a clearly labelled untrusted block with instructions not to follow commands inside it.
- Raw IPs are never stored; per-IP rate limiting uses a one-way hash in memory. Rate limits: 2 interactions per 60 seconds and 5 per 10 minutes per IP, per interaction type.
- The API key lives only in server environment variables. `.env` is gitignored.
- **Core proposals** are never applied by the running app. They are drafted into the database, tested by the `sandbox` service (separate container, `network_mode: none`, no secrets, throwaway copy of `src/` + `tests/`), and left in the Atelier panel with their diff and output for human review. Deployment happens only through the owner's normal git compose flow after approval.
- There is no automated moderation pipeline in v1. The owner can remove individual messages directly from SQLite or reset the world by deleting `data/`.

This is a friends-and-family toy, not a hardened multi-tenant service. Treat it accordingly.

---

## Production deployment

The repo includes a production Compose file for a server with a domain:

```bash
git clone https://github.com/CoodayeA/poppop.git /srv/poppop
cd /srv/poppop
cp .env.example .env   # production values: API key, TRUST_PROXY=1, PUBLIC_URL=https://your.domain
docker compose -f deploy/compose.yml up -d --build
```

`deploy/compose.yml` runs the app container plus Caddy on ports 80 and 443, with automatic HTTPS. The Caddyfile is pre-filled for `poppop.itsmecody.com`; change the domain in `deploy/Caddyfile` to host it elsewhere. The Compose file also pins Caddy's published ports to buffalo's public IPv4 (`107.173.143.40`) because tailscaled already holds port 443 on the tailnet IP; update those bindings for your server. Point an `A` record for your chosen hostname at the server's public IPv4 address, open ports 80 and 443, and you are done. The app container is not exposed directly; Caddy proxies to it over the internal Docker network.

On our server (buffalo), data lives at `/srv/poppop/data`, and the production environment is `/srv/poppop/.env`. The existing `itsmecody.com` homepage stays where it is.

---

## Development

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm build
```

Tests cover the brain JSON schemas, the live DeepSeek client against a fake local API (including repair retries), plan resolution and simulation timing, budget and rate limiting, memory salience, the painting generator, the full runtime wake/reflection loop with fake timers, and API validation. `BRAIN_MODE=mock` makes all of this deterministic and free.

**Stack:** TypeScript, Fastify 5, built-in `node:sqlite`, Zod, Luxon, React 19, Three.js, Vite 8, Vitest 5, Docker, Caddy. Fonts are Fraunces and DM Sans, bundled locally.

**Layout:**

```
src/
  shared/    types, catalog, nav graph, act schema helpers
  server/    config, db, repo, sim, runtime, budget, rate-limit, hub, painting, HTTP server
    brain/   prompts, context, schema, DeepSeek client, mock brain, fallback
  client/    React app, panel, modals, Three.js scene (sky, environment, creature, props)
tests/       unit + integration tests
deploy/      production compose + Caddyfile
docs/        design spec and screenshots
```

---

## Notes and limitations

- The creature is curious but not a general assistant; it cannot chat on demand. Notes are read on its next wake (up to ~20 minutes during the day, longer while it sleeps).
- Model output is validated and clamped but still occasionally surprising. That is part of the point.
- The world layout is fixed; identity affects home placement, palette accents, behavior, and what it makes — not the terrain.
- Weather is cosmetic and chosen once per local day.
- The creature's reading is through DeepSeek Search/Fetch; it cannot freely crawl arbitrary sites on the server. Its source reading is limited to `src/`, `docs/`, and `README.md`. Its visual perception is limited to the two headless views of its own clearing.
- No audio yet. No live chat. Those are planned as future extensions, not v1 promises.
- PopPop was inspired by the genre of autonomous AI pets like **Pino** ([pinos.world](https://pinos.world)) and **Zephyr's World**. It is an independent project, not affiliated with either.

## License

MIT — see [LICENSE](LICENSE). Take it, run your own PopPop, make it yours.

Built with [DeepSeek-V4.1-Flash-1214](https://api-docs.deepseek.com/) and a great deal of affection for small quiet things.
