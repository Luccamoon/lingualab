# LinguaLab

English learning for your CS study life — typing drills, lecture dictation, and FSRS-like
spaced repetition. Built for a single user; all your data stays in your own database.

**Stack:** Next.js 14 (App Router) · React 18 · TypeScript · Tailwind CSS · Prisma + SQLite · Howler.
AI features go through a swappable provider interface (OpenAI / Qwen / local Ollama).

---

## 1. Setup

```bash
npm install            # installs deps + generates the Prisma client
cp .env.example .env   # then fill in the keys you need (see below)
npm run db:push        # creates the SQLite schema (prisma/dev.db)
npm run dev            # http://localhost:3000
```

Other scripts:

| Script | Purpose |
| --- | --- |
| `npm run build` | `prisma generate` + production build |
| `npm run start` | serve the production build |
| `npm test` | vitest unit tests (typing, SRS, diff, queue, backup) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run db:push` | sync the SQLite schema |
| `node scripts/gen-icons.mjs` | regenerate PWA icons |

### Environment variables (`.env`, never committed)

| Variable | Needed for | Notes |
| --- | --- | --- |
| `DATABASE_URL` | everything | `file:./dev.db` (relative to `prisma/`) |
| `AI_PROVIDER` | AI routes | `openai` \| `qwen` \| `ollama` |
| `OPENAI_API_KEY` / `OPENAI_MODEL` | OpenAI chat + Whisper | |
| `QWEN_API_KEY` / `QWEN_MODEL` / `QWEN_BASE_URL` | Qwen (DashScope compatible mode) | |
| `OLLAMA_BASE_URL` / `OLLAMA_MODEL` | local Ollama | no key; run `ollama serve` |
| `WHISPER_API_KEY` / `WHISPER_BASE_URL` / `WHISPER_MODEL` | transcription | falls back to `OPENAI_API_KEY` |

Keys are read **only** from `process.env` on the server. `.env`, the SQLite file, and uploaded
audio are all git-ignored. Without a key, the AI/transcribe routes return a clear `503/502`
error — the rest of the app (drill, review, dashboard) works fully offline.

---

## 2. Deck format

Three built-in decks are seeded (60 cards each; new decks are added to existing
installs automatically without touching your progress):

- `src/data/awl.json` — Academic Word List
- `src/data/cs-terms.json` — CS / technical terms
- `src/data/ielts.json` — IELTS core vocabulary (environment, education, health, society, writing)

Each entry:

```json
{
  "surface": "algorithm",
  "translation": "算法",
  "phonetic": "/ˈælɡərɪðəm/",
  "context": "Dijkstra's algorithm finds the shortest path in a weighted graph."
}
```

**Your custom wordbook** accepts the same shape via *Wordbook → Import JSON* (an array of
entries; `surface` is required, the rest optional). Missed words from Drill and Dictation are
added here automatically, with the original sentence as `context`. Export the wordbook (or the
whole database) as JSON from the UI at any time.

Card scheduling fields (`due / interval / ease / reps / lapses`) live in SQLite and are managed
by the pure scheduler in `src/lib/srs.ts` (`schedule(card, rating)`).

---

## 3. Add your own lecture material

*Dictation → Add a lecture*:

1. **Upload audio** (mp3/wav/m4a/webm). The server sends it to Whisper
   (`response_format=verbose_json`) and stores timestamped segments as `Lecture.transcript`.
   The audio file is kept (`data/uploads/`) so you can replay each segment at 0.5–1.5× speed.
2. **Paste a YouTube URL.** The server extracts audio with `yt-dlp` + `ffmpeg`, then transcribes.
   ⚠️ This requires `yt-dlp` and `ffmpeg` installed on the host; without them you get a clear error.

Then pick the lecture and type each sentence. Your text is diffed word-by-word against the
transcript (green = correct, red = wrong, amber = extra, blue = missed); missed words go to your
wordbook with the lecture sentence as context.

> No Whisper key? You can still practise: the player falls back to browser speech synthesis.

---

## 4. Offline / PWA

LinguaLab is installable (manifest + service worker). The SW caches the app shell and API reads,
so drills and review work offline against cached data. Writes made while offline are queued in
IndexedDB and replayed automatically when you reconnect (a toast confirms the sync).

---

## 5. Deployment

> **Important:** the current build uses **SQLite on local disk**. Serverless platforms with an
> ephemeral filesystem (e.g. Vercel) will **lose the database on cold starts**. Pick accordingly.

### Railway (recommended for the SQLite build)

`railway.json` is included. Steps:

1. Create a service from this repo; Nixpacks builds it.
2. Add a **persistent volume** mounted at `/data`, and set `DATABASE_URL=file:/data/prod.db`.
3. Set the env vars from §1 in the Railway dashboard.
4. The start command runs `prisma db push` then `next start` on `$PORT`.

### Vercel (with Turso / libSQL)

Local SQLite does not survive serverless cold starts, so use Turso:

1. Create a database at [turso.tech](https://turso.tech) and get its URL + auth token.
2. In `.env` (locally) and *Project → Settings → Environment Variables* (Vercel):
   `DATABASE_URL=libsql://your-db-yourorg.turso.io`, `DATABASE_AUTH_TOKEN=...`, plus the AI vars.
3. Create the remote schema once: `npm run db:push:libsql`.
4. Deploy. The app auto-detects `libsql://` URLs and uses the Prisma libSQL driver adapter —
   no code changes needed. (`DATABASE_ADAPTER=libsql` forces the adapter even for `file:` URLs.)

Note: uploaded lecture audio is still written to local disk; on Vercel it will not persist
across deployments. Use Railway with a volume if you need durable audio storage.

### Production build notes

- `postcss.config.js` uses CommonJS (`module.exports`) — required because the package is not ESM.
- `prisma generate` runs in `postinstall` and in the build command so the client always exists.
- API routes use the Node.js runtime (`export const runtime = 'nodejs'`).

---

## 6. Roadmap

- [x] **M1** Daily Drill + wordbook + persistence
- [x] **M2** FSRS-like scheduler + review queue + dashboard + JSON backup
- [x] **M3** Next.js + Prisma + SQLite · `/api/transcribe` · `/api/ai` · Dictation
- [x] **M4** Deployment config · PWA offline · accessibility & UX polish · README
- [x] **M5** Reading Lab UI (annotate a paper excerpt → push terms to SRS)
- [x] **M6** Speaking Tutor UI (streaming role-play → extract review cards)
- [x] **M7** Writing Coach UI (rewrite with per-change explanations)
- [x] Turso/libSQL adapter for true serverless persistence
- [x] Lecture library management (rename/delete with audio cleanup)
- [ ] Audio waveform scrubbing

The AI backend for M5–M7 already exists (`/api/ai`: `reading-annotate`, `speaking-roleplay`,
`writing-coach`, `speaking-extract`); prompts are tunable in `src/lib/prompts.ts`.

---

## Keyboard shortcuts

Press <kbd>?</kbd> anywhere for the full overlay. Highlights: Drill <kbd>Enter</kbd> submit /
<kbd>Ctrl+Enter</kbd> reveal / <kbd>Tab</kbd> skip / <kbd>R</kbd> replay; Review <kbd>1–4</kbd> rate;
Dictation <kbd>Ctrl+Enter</kbd> check / next.