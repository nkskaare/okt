# Økt

A training diary you host yourself. Say or type what you did, and it is stored precisely:

> "Leg extensions, 35 kilos, 10 reps, 2 sets"

It follows the [Open Exercise Specification](https://github.com/nkskaare/open-exercise-specification) (OES), so it can log any sport, and the diary can be exported to one file that any AI can read.

Status: early prototype.

## How it works

1. Write your sport and press the record button. The session keeps the time, and the place or the route if you want.
2. Tap the microphone to send voice messages along the way, such as "squats, five at eighty" and then "same again". Typing works too.
3. An AI turns each message into sets, and asks about anything vague, such as "a handful". Plain repeats such as "same again" are handled without it, and **Add again** repeats a set with one tap, also without a connection. Tap a number to correct it. A question stays with the message it was about: say something else and it waits under **Messages**, where you can answer or skip it. Messages not read yet can be edited or dropped there too. Afterwards you get a summary to check, with a pencil on each exercise.
4. Pause, then finish. Everything is shown for a last check. Numbers that were not in your words are pointed out.
5. The server validates it with the spec's own validator and stores it. No AI is involved in this step.
6. **Export for an AI** gives one file with your logs, the definitions they use and how to read them.

With a plan, **Record** shows what is on it today, and starts it with one tap. See [Plans](#plans).

A session that is already over can be described in one go, read from a watch file or filled in by hand. Exercises are found while you type, by name or by what they are, such as "barbell". Everything also works without any AI.

A session going on is kept in the browser, so it survives closing the page, but not clearing the browser's data. It reaches the server when you save it.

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

The AI is sent what you type, the packs and your remembered names. When you correct a session, it is sent that session too, and what the plan said if it was planned. When you change a plan, it is sent the plan, which of its sessions are done, and when the sessions of your other plans are. It is never sent the rest of your diary.

For a local model, start the bundled Ollama and download a model once:

```bash
docker compose --profile local up -d --build
```

```bash
docker compose exec ollama ollama pull qwen3:8b
```

Keys are only read from the server's environment. They are never typed into the app, stored in the database or sent to the browser. To avoid a Claude key altogether while developing, see [Develop](#develop).

### Speech

The microphone button needs two things: a server that turns speech into text, and HTTPS, since browsers block the microphone on other pages than localhost. For HTTPS, see [Use it from your phone](#use-it-from-your-phone).

A speech server is bundled, and keeps your voice on your machine. Add this to `.env`:

```bash
COMPOSE_PROFILES=speech
TRANSCRIBE_BASE_URL=http://speech:8000/v1
TRANSCRIBE_MODEL=Systran/faster-whisper-small
TRANSCRIBE_LANGUAGE=en
```

```bash
docker compose up -d --build
```

The model is downloaded the first time. **Settings** in the app says whether speech works, and what is missing if not.

This is [Speaches](https://github.com/speaches-ai/speaches) running OpenAI's open Whisper model. If it mishears you, set the model to `deepdml/faster-whisper-large-v3-turbo-ct2`. It is more accurate, but about three times slower without a graphics card. `TRANSCRIBE_LANGUAGE` is the language you speak, such as `en` or `no`. Without it, the server guesses the language of every message, which takes about as long as writing it down, and goes wrong with short ones. The names you have taught the app are sent along, so it spells them right.

Any other server with an OpenAI-style `/audio/transcriptions` works too.

Keyboard dictation and tools such as Wispr Flow type straight into the text box, so they need none of this.

### Plans

**Plan** shows your week. There are three ways to add a plan, and all end in a form to check before it is saved:

- **Describe or paste.** Say what you do each week, paste a plan from anywhere, or ask the AI for one. It keeps ranges such as 6–8 reps. Numbers that are not in your words are listed.
- **By hand.** Choose sessions, days and exercises. A target can be `8`, `8-12`, `8+` or `<=8`.
- **OES file.** A plan in the specification's own format, such as one another AI wrote.

**Start** records a session from the plan. What is left of it is on the screen, and one tap logs a set as planned. Only exact numbers are filled in, so for a range you are asked what it was. You can also say "first set as planned". A session you logged some other way can be linked to the plan when you check it, and one that was a few days early or late still counts.

When life comes up, tap a session to move, remove or change it, or write "I can't train on Thursday, move it to Friday". For the latter the AI only names the changes. Code makes them, so the rest of the plan stays as it is, and you see them before they are saved. You can also move a session and everything after it, and undo the last change.

Each session has its own schedule: every week on some weekdays, on days of the plan (once, or again every so many days), on one date, or in turn with the others. Moving the start of a plan moves its days, while weekdays and dates stay put. A plan goes on until its end, or until you end it.

Plans may overlap, such as one for climbing and one for running. The week shows them together, and warns when two hard sessions (effort 4 or 5) come on the same day or in a row. It only knows how hard a session is if the plan says so.

Goals and blocks from a plan file are kept and shown, but are so far only changed in the text. Each block is a plan of its own, and the app asks when to start it once the one before is over.

Every change edits the plan document itself, which you find under **Document**. Every version is kept until you delete the plan, and **History** lists them like a git log: what was done, when, and the lines that changed. You can go back to any of them, which adds a new version on top. Days that are over show what the plan said on that day, so a change never alters what you planned before it. For a plan with a new goal, end the old one and make a new.

When a session that repeats is skipped once, the date goes in its `except`. When it is moved once, the new day is a session of its own with a `date`. **Going away?** skips a period in all your plans, and you can see and remove skipped dates when you edit the plan. A session you simply missed changes nothing: the plan stays as it was, so it can be compared with what you did. If you move a missed session to another day, it is planned again there, and the missed one stays.

If you move a session to another day every time, a single skipped date moves with it, while a period stays put. If you move everything after a date and the rhythm of a session changes, such as every third day moved by one, it becomes a new session from then on.

### When a set was finished

While a session is being recorded, a message that adds one set also notes when it was finished: the moment you began to speak, sent the text or tapped **Add again**. A message with several sets notes nothing, since only you know when each of them was. Nor does anything logged afterwards. You can correct or clear the time before saving.

From these times the app shows how far apart the sets were. That is the rest and the set itself, so it is only called rest when you gave it, or when the next set has a duration.

### Without contact with the server

Messages, voice included, are kept on the phone and sent when the server is back. The app looks for it every ten seconds. You can finish the session meanwhile: it goes on to the summary by itself, or right away with **Finish without waiting**. **Add again** and corrections by hand need no server.

The app also opens without the server, once it has been opened with it over HTTPS (or on localhost). You can then record, finish and correct a new session. Saving, **Logs** and **Analytics** need the server.

### Location

Chosen when you start a session, and remembered for each sport:

| | What it does |
|---|---|
| Off | Nothing |
| Place | Finds you once, and fills in the place if you have named it before. Where your places are stays in the browser |
| Route | Records distance, speed and elevation, and stores them as a GPX file with the session |

Browsers stop the GPS when the screen locks or another app is open. The app keeps the screen on, leaves holes out of the distance, and asks you when some of the route is missing. For long sessions outdoors, a watch file is better. Heart rate and steps are not available to a web page, so they also need a watch file.

### Watches and other sensors

**Add watch file** takes FIT, GPX and TCX, also inside a ZIP or gzip. FIT is the best choice, since it has what the watch itself worked out. In Garmin Connect on the web, open the activity and choose **Export Original**.

A file can start a session or be added to one you described, as long as both are on the same day. It gives heart rate, power, speed and elevation. For running and cross-country skiing it also fills in distance and time. No AI is involved, and none is sent the samples. Positions are used only to measure a GPX file, which has no distance of its own, but they stay in the stored file.

Enter your weight in **Settings**. Each one is kept with its date, and a session uses the latest from before it started. Other single readings, such as morning heart rate variability, are under **Readings** in **Logs**, where you can also delete a weight. Your height is in **Settings** too, and so far only goes into the export for an AI.

Other programs, such as a phone shortcut, can send readings too:

```bash
curl http://localhost:3000/api/measurements -H 'content-type: application/json' -d '{"measurements": [{"at": "2026-12-30T06:30:00+01:00", "dimension": "heart_rate_variability", "value": 62, "source": "watch"}]}'
```

`unit` is optional, and is one of the spec's units for that dimension. Sending a reading again replaces it. With a password, add `-u okt:PASSWORD`.

### Use it from your phone

The app is only reachable from the machine it runs on. Do not put it on the open internet. A private network such as [Tailscale](https://tailscale.com) gives your phone access, with HTTPS:

```bash
tailscale serve --bg 3000
```

If the address hangs, Tailscale could not get a certificate. `tailscale cert` with your full `.ts.net` name says why. Usually **HTTPS Certificates** is off in the [DNS settings](https://login.tailscale.com/admin/dns), or another VPN, such as a company's, blocks the lookup. Turn that VPN off and try again. `tailscale serve --bg --http=80 3000` works without them, but then the browser blocks the microphone and location.

If others can reach the machine, set `OKT_PASSWORD` too. The user name is `okt`.

To use it as an app on an iPhone:

1. Save any session you are recording in Safari. The app has storage of its own, so a session, messages not yet sent, the theme and your places do not come along.
2. Open the `https://` address in Safari.
3. Tap **Share**, then **Add to Home Screen**.

Deleting the app also deletes a session that is not saved. Updates need no new installation, except for a new icon, which iOS only takes when you add the app again. iOS may ask for the microphone each time the app is opened, and keeps the screen on for a route only from iOS 18.4. When you have updated the server, **Record** offers the new version.

### Analytics

A sport can be called anything. The app gives it an icon from its name, in English or Norwegian, and you can choose another under **Settings**, where every sport in your sessions and plans is listed.

**Calendar** shows all your plans and everything you have logged, month by month. A bar shows how long each plan goes on, and each session has the icon of its sport, whether it was planned or not. Tap a day to see its sessions, and to start, move, change or remove what is planned.

**Analytics** has a tab for everything and one for each of the sports you do most. Each tab is a view with its own period: 4 weeks, 3 months (13 whole weeks), a year, everything or the dates you choose. With the buttons beside the tabs you can add, change, move and delete views, and choose for each:

- which sports it is about, such as all kinds of skiing in one
- which charts it has, and in which order. There can be several of the same, such as one for each lift
- whether to add up per week or month

Views are stored on the server, so they are the same on every device. The charts are:

- sessions, time, distance, load lifted and hard sets, next to the same number of days before

- each week or month, by sport or together
- the body from the front and back, coloured by [hard sets](#hard-sets), sets or load lifted. For the last two, main and also trained are kept apart, since the packs do not say how much an exercise trains each
- the last 7 days compared with what is usual for you, by body part

  In both, tap a body part to look closer at it, and then one of its exercises. Every chart on the page follows, except readings. The bar at the bottom shows what is selected, and is the way back
- one exercise over time, such as estimated one-rep max (bodyweight exercises use your latest weight), pace, total reps or hardest grade
- pace against average heart rate
- readings with their 7 day mean

Which numbers are offered follows from the fields in the exercise packs, so your own exercises work too. Everything is calculated from the logs when you open the page, in `src/core/analytics.ts`, and nothing calculated is stored. The charts are drawn with [Observable Plot](https://observablehq.com/plot/), which is built on D3. A session with a watch file also shows its curves, such as heart rate, and marks when each set was finished.

#### Hard sets

Kilos cannot be compared between a leg press and a lateral raise, and an easy set is not a hard one. Hard sets can be added together. They are estimates:

- A set to failure counts as 1, and half as much for every 5 reps you had left.
- Reps left are worked out from the load, the reps and your best estimated one-rep max of that exercise in the 12 weeks up to the set. With a best of 100 kg, about 7.5 reps are possible at 80 kg, so a set of 5 counts as 0.71. If you never go close to failure, your best is set too low, and your sets count as harder than they were.
- If the load, the reps or the best is not known, 2 reps left are assumed, and the chart says for how many sets.
- Body parts the exercise also trains get half. A set with one arm or leg counts half.
- Warm-ups and endurance are not in it. The load of a run depends on heart rate and time, not on sets.

**Compared with usual** sets the last 7 days against up to 12 weeks before, and needs at least 4. Usual is the middle week (the median), and the range that 8 of 10 weeks are within, with room for at least a fifth and one set more or less. It shows what has changed. It does not predict injuries.

The numbers behind this are at the top of `src/core/hard-sets.ts`.

### Exercise packs

A pack defines exercises and scales, such as climbing grades. Under **Settings** you can turn packs on and off for new sessions, make your own, or add one from a link, a file or pasted text. It is validated first, and an added version never changes. Turning a pack off leaves earlier sessions as they are. The AI only knows the packs that are on, so fewer packs also means shorter requests.

### Themes

Under **Settings**, choose one, or to make your own from eight colours. A theme can be copied and pasted as text. It is kept in the browser, so each device can have its own.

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
| `plans` | Plan, exactly as in the spec, under `plan` | Yes, and every earlier version is kept in `versions` |
| `aliases` | Name you taught it | Yes |
| `recordings` | Watch file: its samples in stored units, one list per dimension | Never. Deleted with its session, or later if the draft was not saved within a day |
| `files` | Watch file, exactly as it came | As above |
| `settings` | Setting, such as the packs that are off, the icons you chose for sports, or the views in Analytics | Yes |
| `measurements` | Single reading, as in the spec, under `measurement` | Yes |

Sessions are plain documents, so MongoDB can query them directly. Total reps per exercise, for example:

```js
db.sessions.aggregate([
  { $unwind: "$session.entries" },
  { $unwind: "$session.entries.sets" },
  { $group: { _id: "$session.entries.exercise", reps: { $sum: "$session.entries.sets.reps" } } },
])
```

This leaves out supersets, whose entries are one level down in `group`.

### Pinned packs

A log is identified by its pack versions. When any pack gets a new version, the next session starts a new log, and earlier sessions keep being read with the versions they were logged with. The first time a version is pinned, a copy is stored with the diary.

- **Your own packs, and versions from 1.0:** the diary keeps using its copy. If the spec's file is changed later, the app says so.
- **The spec's versions below 1.0:** the spec is a prerelease and changes them in place, so the diary follows. New exercises are there at once. Nothing is converted, so what was stored in an older form may break and has to be deleted.

If a session has something the spec no longer accepts, the server's log says what when it starts.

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
src/adapters/  One file per outside thing: MongoDB, Claude, OpenAI-style servers, watch files, the spec
src/http.ts    The web API
src/main.ts    Chooses the adapters from the environment
web/           The app in the browser. Colours are only in themes.ts
```

### From words to data

The AI is never trusted to get the format right. Each message goes through these steps, in `src/core/interpret.ts` and `Diary.interpret`:

1. **Ask.** The request has the rules, every exercise and field in the packs that are on, the units, your remembered names, the session so far and what was said.
2. **Constrain.** `Answer`, a zod schema, is the one definition of the reply. It is sent as a JSON Schema, and Claude and most OpenAI-style servers hold the model to it while it writes.
3. **Check the shape.** The reply is parsed with the same schema, in case the server ignored it.
4. **Convert.** The reply has amounts as they were said, such as "35" and "kg". Code turns them into stored units, and an effort of 7 out of 10 into 4 out of 5. The AI never sees when sets were finished, and code puts that back.
5. **Validate.** The specification's validator checks that every exercise, field, unit and level exists in the packs.
6. **Retry once.** If step 3, 4 or 5 finds a problem, the AI gets its answer back with the list of problems.
7. **Point out guesses.** Numbers that are not in your words are listed for you to check.

Saving validates again, without any AI.

Plans go the same way, in `src/core/draft-plan.ts` and `Diary.interpretPlan`. A new plan is written in full. For one that is saved the reply is a list of changes, which `src/core/plans.ts` makes.

To add a kind of watch file, implement `RecordingReader` and list it in `src/adapters/recording-files.ts`. To add an AI model, a transcription service or another database, implement its port from `src/core/ports.ts` in a new file in `src/adapters/`, and choose it in `src/main.ts`.

### Update the spec

The spec is an npm dependency from its main branch. `package-lock.json` holds the exact commit, so it changes only when you ask for a newer one:

```bash
npm install github:nkskaare/open-exercise-specification
```

Follow the newest form only, without support for the old one. Shares of body weight are in `src/core/load.ts`.

## Licence

[AGPL-3.0](LICENSE). If you run a changed version that others can use, you must offer them its source code. The specification has its own licence, MIT, and so do two icons in `web/icons.ts`.
