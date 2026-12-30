# Økt

A training diary you host yourself. Say or type what you did, and it is stored precisely:

> "Leg extensions, 35 kilos, 10 reps, 2 sets"

It follows the [Open Exercise Specification](https://github.com/nkskaare/open-exercise-specification) (OES), so it can log any sport, and the diary can be exported to one file that any AI can read.

Status: early prototype.

## How it works

1. You type, dictate or record what you did.
2. An AI turns that into a draft, and asks about anything vague, such as "a handful".
3. You check the draft and correct it. Numbers that were not in your words are pointed out.
4. The server validates it with the spec's own validator and stores it. No AI is involved in this step.
5. **Export for an AI** gives one file with your logs, the definitions they use and how to read them.

Everything can also be filled in by hand, without any AI.

## Run it

Needs Docker.

```bash
git clone https://github.com/nkskaare/okt.git && cd okt
```

```bash
cp .env.example .env
```

Choose an AI in `.env` (see below), then:

```bash
docker compose up -d --build
```

Open http://localhost:3000.

### Choose an AI

| | In `.env` | Your words go to |
|---|---|---|
| Claude | `ANTHROPIC_API_KEY` | Anthropic |
| Local model | `LLM_PROVIDER=openai-compatible` and the lines for a local model | Nowhere |
| Any service with an OpenAI-style API | `LLM_PROVIDER=openai-compatible`, `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY` | That service |
| None | `LLM_PROVIDER=none` | Nowhere |

The AI is sent what you type, the packs and your remembered names. When you correct a session, it is sent that session too. It is never sent the rest of your diary.

For a local model, start the bundled Ollama and download a model once:

```bash
docker compose --profile local up -d --build
```

```bash
docker compose exec ollama ollama pull qwen3:8b
```

Keys are only read from the server's environment. They are never typed into the app, stored in the database or sent to the browser. To avoid a Claude key altogether while developing, see [Develop](#develop).

### Speech

Keyboard dictation and tools such as Wispr Flow type straight into the text box, so they need no setup. To get a **Record** button instead, point `TRANSCRIBE_BASE_URL` and `TRANSCRIBE_MODEL` at any server with an OpenAI-style `/audio/transcriptions`, local or remote. Browsers only allow the microphone over HTTPS or on localhost.

### Use it from your phone

The app is only reachable from the machine it runs on. Do not put it on the open internet. A private network such as [Tailscale](https://tailscale.com) gives your phone access, with HTTPS:

```bash
tailscale serve --bg 3000
```

If others can reach the machine, set `OKT_PASSWORD` too. The user name is `okt`.

## Your data

It is in MongoDB, in the Docker volume `okt_mongo`. `docker compose down -v` deletes it. Back it up with:

```bash
docker compose exec -T mongo mongodump --archive --gzip --db okt > backup.archive
```

Restore into an empty database with:

```bash
docker compose exec -T mongo mongorestore --archive --gzip < backup.archive
```

| Collection | One document per | Can it change? |
|---|---|---|
| `sessions` | Session, exactly as in the spec, under `session` | Yes, `revision` counts the changes |
| `logs` | Set of pinned pack versions | Never |
| `packs` | Pack version that a log has pinned, or that you published | Never |
| `aliases` | Name you taught it | Yes |

Sessions are plain documents, so MongoDB can query them directly. Total reps per exercise, for example:

```js
db.sessions.aggregate([
  { $unwind: "$session.entries" },
  { $unwind: "$session.entries.sets" },
  { $group: { _id: "$session.entries.exercise", reps: { $sum: "$session.entries.sets.reps" } } },
])
```

This leaves out supersets, whose entries are one level down in `group`.

### Pinned packs never change

A log is identified by its pack versions. When any pack gets a new version, the next session starts a new log, and earlier sessions keep being read with the versions they were logged with. The first time a version is pinned, a copy is stored with the diary. If the spec's file for that version is changed later, the diary keeps using its copy and says so.

## Develop

Needs Node 22.18 or later, and MongoDB on port 27017.

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:5173. Outside Docker, the Claude adapter also accepts a browser sign-in instead of a key: run `ant auth login` ([Anthropic's CLI](https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart)) and leave `ANTHROPIC_API_KEY` out of `.env`.

```bash
npm run check && npm test
```

Set `MONGODB_TEST_URL` to run the storage tests against MongoDB too. **That database is deleted first.**

### Where things are

```
src/core/      What the app does. Knows no database, web server or AI vendor
  ports.ts     What the core needs from outside
src/adapters/  One file per outside thing: MongoDB, Claude, OpenAI-style servers, the spec
src/http.ts    The web API
src/main.ts    Chooses the adapters from the environment
web/           The app in the browser
```

To add an AI model, a transcription service or another database, implement its port from `src/core/ports.ts` in a new file in `src/adapters/`, and choose it in `src/main.ts`.

### Update the spec

The spec is an npm dependency, pinned to a commit in `package.json`. To move to a newer one:

```bash
npm install github:nkskaare/open-exercise-specification#COMMIT
```
