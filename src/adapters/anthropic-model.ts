import Anthropic from "@anthropic-ai/sdk";
import { ServiceError, type LanguageModel } from "../core/ports.ts";

/**
 * Claude. The SDK finds the credentials itself: ANTHROPIC_API_KEY, workload
 * identity federation, or the browser sign-in from `ant auth login`.
 */
export function anthropicModel(model: string): LanguageModel {
  const client = new Anthropic();
  // If a safety classifier wrongly declines, the API retries on another Claude model.
  const fallback = /^claude-(opus-5|fable-5|sonnet-5-[56])/.test(model)
    ? { betas: ["server-side-fallback-2026-07-01" as const], fallbacks: "default" as const }
    : {};
  return {
    name: model,
    async complete({ system, user, schema }) {
      try {
        const response = await client.beta.messages.stream({
          model,
          max_tokens: 32000,
          system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
          messages: [{ role: "user", content: user }],
          output_config: { effort: "medium", format: { type: "json_schema", schema } },
          ...fallback,
        }).finalMessage();
        if (response.stop_reason !== "end_turn") throw new ServiceError(`${model} gave no usable answer (${response.stop_reason}). Try again.`);
        const text = response.content.findLast((b) => b.type === "text")?.text;
        return JSON.parse(text ?? "");
      } catch (e) {
        if (e instanceof ServiceError) throw e;
        if (e instanceof Anthropic.AuthenticationError) throw new ServiceError("Claude did not accept the credentials. Check the server's AI settings.");
        if (e instanceof Anthropic.RateLimitError) throw new ServiceError("Claude is rate limited right now. Wait a moment and try again.");
        if (e instanceof Anthropic.APIConnectionError) throw new ServiceError("Could not reach Claude. Check the server's network.");
        if (e instanceof Anthropic.APIError) throw new ServiceError(`Claude answered with an error: ${e.message}`);
        if (e instanceof SyntaxError) throw new ServiceError(`${model} answered with broken JSON. Try again.`);
        // The SDK found no credentials at all.
        if (e instanceof Anthropic.AnthropicError) throw new ServiceError(`Claude is not set up: ${e.message}`);
        throw e;
      }
    },
  };
}
