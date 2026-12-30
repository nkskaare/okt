import { ServiceError, type LanguageModel, type Transcriber } from "../core/ports.ts";

/** Any server that speaks the OpenAI API: Ollama, LM Studio, vLLM, OpenRouter, OpenAI and others. */
export interface Endpoint {
  /** Including /v1, such as http://localhost:11434/v1 */
  baseUrl: string;
  model: string;
  apiKey?: string;
}

async function request({ baseUrl, model, apiKey }: Endpoint, path: string, body?: FormData | string, seconds = 300): Promise<any> {
  let response: Response;
  try {
    response = await fetch(`${baseUrl.replace(/\/$/, "")}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        ...(typeof body === "string" && { "content-type": "application/json" }),
        ...(apiKey && { authorization: `Bearer ${apiKey}` }),
      },
      body,
      signal: AbortSignal.timeout(seconds * 1000),
    });
  } catch (e) {
    throw new ServiceError(`Could not get an answer from ${model} at ${baseUrl}: ${(e as Error).message}`);
  }
  const text = await response.text();
  if (!response.ok) throw new ServiceError(`${model} answered with an error (${response.status}): ${text.slice(0, 300)}`);
  try {
    return JSON.parse(text);
  } catch {
    throw new ServiceError(`${model} answered with something that is not JSON.`);
  }
}

/** `reasoningEffort` is sent only when set, since not every server knows it. */
export function openAiCompatibleModel(endpoint: Endpoint & { reasoningEffort?: string }): LanguageModel {
  return {
    name: endpoint.model,
    async complete({ system, user, schema }) {
      const answer = await request(endpoint, "/chat/completions", JSON.stringify({
        model: endpoint.model,
        ...(endpoint.reasoningEffort && { reasoning_effort: endpoint.reasoningEffort }),
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
        response_format: { type: "json_schema", json_schema: { name: "training", strict: true, schema } },
      }));
      const choice = answer.choices?.[0];
      try {
        return JSON.parse(choice.message.content);
      } catch {
        throw new ServiceError(`${endpoint.model} gave no usable answer (${choice?.finish_reason ?? "empty"}). Try again.`);
      }
    },
  };
}

/** Without a language the server guesses it for each message, which goes wrong with short ones. */
export function openAiCompatibleTranscriber(endpoint: Endpoint & { language?: string }): Transcriber {
  return {
    name: endpoint.model,
    async transcribe(audio, mimeType, hint) {
      const form = new FormData();
      const extension = /mp4|m4a/.test(mimeType) ? "mp4" : /ogg/.test(mimeType) ? "ogg" : /wav/.test(mimeType) ? "wav" : "webm";
      form.set("file", new Blob([audio], { type: mimeType }), `speech.${extension}`);
      form.set("model", endpoint.model);
      if (endpoint.language) form.set("language", endpoint.language);
      if (hint) form.set("prompt", hint);
      const { text } = await request(endpoint, "/audio/transcriptions", form);
      return String(text ?? "").trim();
    },
    async check() {
      const { data } = await request(endpoint, "/models", undefined, 5);
      if (!Array.isArray(data) || !data.some((m) => m?.id === endpoint.model)) throw new ServiceError(`The speech server is running, but does not have ${endpoint.model}. It may still be downloading.`);
    },
  };
}
