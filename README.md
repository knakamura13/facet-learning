# Facet Learning

Quiz drills for coding-interview topics, built around one rule: **a wrong answer is always followed by a follow-up question that checks why it was wrong.**

Each question asks for a pattern, a complexity, or an output. Pick wrongly and the lesson does not stop at showing the answer. It asks a second question aimed at the misconception behind your pick. Choose Two Pointers for a fixed-width window sum and the follow-up asks which detail points to a sliding window instead.

Live: https://facetlearning.app

Status: early. A branching skill tree of paths with lessons, checkpoint exams, spaced review, path and branch practice, offline support, and optional Google sign-in that syncs progress between devices automatically.

## The lesson loop

1. Pick an answer and press **Check**. With **Check on tap** on in Settings, a multiple-choice pick is the answer, and tap-cell and step-trace questions always answer on tap.
2. The footer becomes the feedback panel: **Correct** or **Not quite**. **Continue**.
3. A wrong pick opens the follow-up written for that pick, with a recap of the question above it. Follow-ups do not have follow-ups.
4. The '...' menu on a question saves it for **Review later** or flags it. Settings lists the flags and links each to a prefilled GitHub issue.

## Finding your way

The home screen is the skill tree, and node states are the only progress display. Tap a path for its sheet (a card on desktop and landscape), which lists its skills and checkpoints and offers the next step. Tap a branch for that branch's Practice. The header holds Search, which opens the tree as a list with a search field (also the keyboard and screen-reader alternative to the canvas), and the Review count. The map's controls hold zoom and Settings. Settings holds the sound, haptics, Check on tap, shortcut and Reduce effects switches, the Depth level, the flagged questions, and sign-in. A lesson has its own top bar, and its quit control asks first once anything has been answered.

Single-key shortcuts are on by default: 1 to 9 choose an answer in a lesson. Settings turns them off.

## Spaced review

Every question you answer enters a schedule, and the tree's header shows a **Review** count of what is due today. A Review session runs every due question, every question saved with 'Review later', and every question whose latest answer was wrong (a miss is always due, so weak spots fold into Review), on the same lesson screen, follow-ups included. A miss put right the same day comes back the next day, because only the first answer of a day counts.

- **Grading is by outcome.** Right first try is *good*. Wrong, then the follow-up right, is *hard*. Wrong twice is *again*. Speed is ignored.
- **The first attempt of the day counts.** Retaking a deck the same day is logged but does not move the schedule.
- **Intervals** follow the SM-2 family from learning-korean: 1 day, 3 days, then growing by the question's ease, capped at a year. *Again* resets to tomorrow.
- **The schedule is derived, never stored.** `src/lib/domain/srs.ts` replays the attempt log, so every device that holds the same attempts shows the same Review count. It is pure and takes the clock as a parameter.

## Path and branch practice

**Practice** (`/practice?path=<id>` from a finished path's sheet, or `/practice?branch=<id>` from a branch) asks up to ten questions across the skills of one path or one branch, and nothing needs to be due. It draws from skills you have started, spread across them, least recently practiced first. It runs through the same lesson loop, follow-ups included, and every answer feeds the review schedule. The rules are in `src/lib/review/practice.ts`, derived from the attempt log, so practice syncs across devices with no extra storage.

## Installable and offline

The app is a PWA. `static/manifest.webmanifest` makes it installable (with a Review shortcut), and `src/service-worker.ts` caches the build, the static files, the prerendered pages, and the pages that render only in the browser (a lesson, an exam, review, practice). Decks are compiled into the JavaScript, so every lesson works with no connection, and answers are saved on the device first and sync when the connection returns.

- Page loads go to the network first (4 second timeout) and fall back to the cache, also when the server answers with an error, so a deploy shows up on the next load. `/api/*` is never cached.
- A new version takes over immediately (`skipWaiting` and `clients.claim`) and the page reloads when the worker changes, so a deploy during a lesson can reload the page. Answered questions are already saved. A checkpoint exam is the exception: a reload would end the sitting, so the page waits until the learner leaves it.
- The service worker is registered only in production builds (`src/lib/pwa/register.ts`), because in development it would cache stale modules.
- On Android, Chromium offers its own install prompt. On iPhone, Safari installs through Share, then Add to Home Screen.

## Accounts and sync

Signed out, the app is fully local: attempts and flags live in `localStorage`. Signing in with Google makes progress follow you between devices with no save step. It syncs on load, shortly after each answer, when the tab becomes visible, and when the connection returns.

- **Append-only attempt log.** Each answer is an event with a unique id. Devices exchange events and take the union, so two devices can never conflict, and a retried request stores nothing twice. Attempts recorded before signing in are uploaded on first sync.
- **Flags** merge by id, newest edit wins, and deletions sync as tombstones.
- **The server only stores events** (Postgres). It never computes schedules.
- **Access is one allow-listed Google account.** `ALLOWED_EMAILS` holds the comma-separated addresses that may sign in, and an empty value allows nobody. Every API request checks the list, so removing an address ends its access. Sessions are opaque random tokens whose SHA-256 is stored, in an httpOnly cookie. The OAuth flow is authorization code with PKCE, written by hand in `src/lib/server/googleOauth.ts`.
- **Without `DATABASE_URL`** every `/api/*` route answers "unavailable" and the app stays local-only.

### Setting it up

1. `railway config apply` creates the Postgres service and wires `DATABASE_URL` (see below).
2. In Google Cloud console, create an OAuth client (type **Web application**) and add the authorized redirect URIs `https://<your-domain>/api/auth/google/callback` and `http://localhost:5173/api/auth/google/callback`. While the consent screen is in Testing mode, add your account as a test user.
3. Set these on the Railway service. They are never committed:

   | Variable | Value |
   | --- | --- |
   | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | from the OAuth client |
   | `ALLOWED_EMAILS` | your Google address, comma-separated for several |
   | `ORIGIN` | the public origin, for example `https://facetlearning.app` |

Local development with accounts: put the same variables in `.env` plus a `DATABASE_URL`. `node e2e/pg-server.mjs` starts a throwaway Postgres engine (PGlite) on port 54329, so Docker is not needed.

## Run it

```bash
pnpm install
pnpm dev      # http://localhost:5173, also reachable on your LAN for phone testing
```

| Command                      | What it does                                                            |
| ---------------------------- | ----------------------------------------------------------------------- |
| `pnpm check`                 | svelte-check, plus type-checks of `.railway/railway.ts` and the e2e specs |
| `pnpm test`                  | vitest: lesson rules, scheduling, sync, schema, storage, deck validation, and the SQL against a real Postgres engine (PGlite) |
| `pnpm test:e2e`              | builds the app, starts an in-process Postgres, and runs Playwright on desktop, Android, and iPhone, including two-device sync       |
| `pnpm build` / `pnpm start`  | production build, then the Node server on `$PORT`                       |
| `pnpm pilot:report <export.json>` | the pilot report (#9): each day's answers, each skill's misses and days to mastery, every exam sitting, the most-missed questions and open flags, read from an export of a learner's browser storage at the level it holds (days played at another level are approximate). `scripts/pilot-report.mjs` has the export snippet. Keep exports in `.reference/`, never in the repo |

`pnpm test:e2e` runs desktop and Android (Chromium) and iPhone (WebKit) projects. Install the browsers with `pnpm exec playwright install chromium webkit`. With Chrome installed, `PW_CHANNEL=chrome pnpm test:e2e` reuses it for the Chromium projects. A whole run waits until no other whole run is going on on the computer (`scripts/e2e.mjs`). A run of some specs, such as `pnpm test:e2e e2e/lesson.spec.ts`, starts at once.

## Decks

Decks are YAML files in `content/decks/`. The build validates them, and a deck with a wrong option that has no follow-up does not build. See [content/README.md](content/README.md) for the shape and for what makes a good follow-up. [content/ROADMAP.md](content/ROADMAP.md) maps every topic in the `py-coding-challenges` repo to a deck and says what is done, in review, or planned; a test keeps it in step with `content/decks/`.

## How it is built

- SvelteKit 3, Svelte 5, TypeScript, pnpm. Plain CSS with design tokens. No runtime dependencies in the client bundle beyond the framework.
- A Vite plugin compiles `content/decks/*.yaml` into virtual modules and validates them with zod at build time: a small index of deck titles and question ids for the tree and its Review count, and one lazily loaded module per deck, so a lesson downloads only its own deck.
- The lesson is a pure state machine (`src/lib/domain/lesson.ts`) with unit tests, including randomized play over every shipped deck. Svelte wraps it in `src/lib/lesson/controller.svelte.ts`.
- Attempts and flags are stored in `localStorage` first, so the app works offline and signed out. A signed-in device also syncs them to Postgres through `/api/sync`.
- `/play/[deckId]` renders on the client: option order is shuffled each run, and question order depends on which questions the attempt log says were answered. Other pages are prerendered.
- Accessibility: the target is WCAG 2.2 AA. Options are native radio buttons, dialogs are native `<dialog>` elements that keep Tab inside while open, and axe scans run in the e2e suite. Single-key shortcuts can be switched off on the Settings page.
- Performance: each deck is its own module, so a lesson downloads one deck's content.

## Deploy on Railway

The Railway project is described in code in [`.railway/railway.ts`](.railway/railway.ts) ([Infrastructure as Code](https://docs.railway.com/infrastructure-as-code)): the app service (built from the `Dockerfile`, health-checked on `/healthz`), a Postgres database with a volume, and the variables the app reads. Variable values stay in Railway; the file only declares them with `preserve()`, and `DATABASE_URL` is a reference to the database's private hostname.

First deploy of a new Railway project:

```bash
railway init --name facet-learning   # creates the empty project and links this directory
railway config plan                 # read-only preview
railway config apply                # creates the service from the file
railway domain                      # generates the public *.up.railway.app domain, once
```

The service deploys from the `main` branch of this repo, so the Railway GitHub app needs access to it. After the first apply, a push to `main` redeploys when it changes a path listed under `watchPatterns` in `.railway/railway.ts`. A push that changes only this README, `docs/`, `e2e/` or CI does not. `railway link` attaches an existing project instead of creating one.

Railway never reads `.railway/railway.ts` during a deploy. Pushing or merging an edit changes nothing live until `railway config apply` runs, so the file and the project can quietly disagree. Run the read-only `railway config plan` before each apply, and apply right after merging any change to the file.

`railway config apply` also manages the whole project: a resource missing from the file is planned for deletion, and settings changed only in the dashboard can be overwritten by the next apply. Add new services and settings to the file rather than the dashboard.

## Roadmap

Not built yet: the remaining decks in [content/ROADMAP.md](content/ROADMAP.md) and XP.

## License

[MIT](LICENSE)
