import { serve } from "@hono/node-server";
import { z } from "zod";
import { anthropicModel } from "./adapters/anthropic-model.ts";
import { MongoStore } from "./adapters/mongo-store.ts";
import { openAiCompatibleModel, openAiCompatibleTranscriber } from "./adapters/openai-compatible.ts";
import { recordingFiles } from "./adapters/recording-files.ts";
import { openExerciseSpecification } from "./adapters/specification.ts";
import { Diary } from "./core/diary.ts";
import type { LanguageModel, Transcriber } from "./core/ports.ts";
import { createApp } from "./http.ts";

// The only place that knows which adapters are in use.

const optional = z.string().trim().transform((s) => s || undefined).optional();
const env = z.object({
  PORT: z.coerce.number().default(3000),
  MONGODB_URL: z.string().default("mongodb://localhost:27017/okt"),
  OKT_PASSWORD: optional,
  LLM_PROVIDER: z.enum(["anthropic", "openai-compatible", "none"]).default("anthropic"),
  LLM_MODEL: optional,
  LLM_BASE_URL: optional,
  LLM_API_KEY: optional,
  LLM_REASONING_EFFORT: optional,
  TRANSCRIBE_BASE_URL: optional,
  TRANSCRIBE_MODEL: optional,
  TRANSCRIBE_API_KEY: optional,
  TRANSCRIBE_LANGUAGE: optional,
}).parse(process.env);

function languageModel(): LanguageModel | null {
  if (env.LLM_PROVIDER === "none") return null;
  if (env.LLM_PROVIDER === "anthropic") return anthropicModel(env.LLM_MODEL ?? "claude-opus-5-6");
  if (!env.LLM_BASE_URL || !env.LLM_MODEL) throw new Error("LLM_PROVIDER=openai-compatible needs LLM_BASE_URL and LLM_MODEL");
  return openAiCompatibleModel({ baseUrl: env.LLM_BASE_URL, model: env.LLM_MODEL, apiKey: env.LLM_API_KEY, reasoningEffort: env.LLM_REASONING_EFFORT });
}

function transcriber(): Transcriber | null {
  if (!env.TRANSCRIBE_BASE_URL) return null;
  if (!env.TRANSCRIBE_MODEL) throw new Error("TRANSCRIBE_BASE_URL needs TRANSCRIBE_MODEL");
  return openAiCompatibleTranscriber({ baseUrl: env.TRANSCRIBE_BASE_URL, model: env.TRANSCRIBE_MODEL, apiKey: env.TRANSCRIBE_API_KEY, language: env.TRANSCRIBE_LANGUAGE });
}

const store = await MongoStore.connect(env.MONGODB_URL);
const diary = new Diary({ store, spec: openExerciseSpecification(), model: languageModel(), transcriber: transcriber(), recordings: recordingFiles() });
const { model, changedPacks } = await diary.overview();
if (changedPacks.length) {
  console.warn(`These packs changed after a log pinned them, so the pinned copies are used: ${changedPacks.join(", ")}`);
}
const misfits = await diary.misfits();
if (misfits.length) console.warn(`The spec no longer accepts these. They are kept, but cannot be edited or counted fully until the app adapts:\n${misfits.join("\n")}`);

const server = serve({ fetch: createApp(diary, { password: env.OKT_PASSWORD, webRoot: "dist" }).fetch, port: env.PORT }, () =>
  console.log(`Økt is running on port ${env.PORT}, with ${model ?? "no AI model"}`));

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => server.close(() => void store.close().then(() => process.exit(0))));
}
