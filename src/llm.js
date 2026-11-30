import OpenAI from "openai";
import { config } from "./config.js";

/**
 * Returns complete(messages) -> Promise<string>. Keeping the SDK behind this one
 * function lets the generation loop be tested with scripted responses.
 * The SDK already retries 429s and 5xx errors, so no extra retry logic is needed here.
 */
export function createCompleter({
  apiKey = config.openaiApiKey,
  model = config.openaiModel,
  temperature = config.openaiTemperature,
} = {}) {
  const client = new OpenAI({ apiKey, timeout: 60_000, maxRetries: 2 });

  return async function complete(messages) {
    const response = await client.chat.completions.create({
      model,
      messages,
      ...(Number.isFinite(temperature) && { temperature }),
    });
    const text = response.choices[0]?.message?.content;
    if (!text) throw new Error("OpenAI returned an empty response");
    return text;
  };
}
