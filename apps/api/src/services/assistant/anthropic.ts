import { config } from "../../config.js";
import type { ModelReply } from "./chat.js";
import type { ToolDef } from "./tools.js";

/** Calls the Anthropic Messages API over HTTPS. The key stays on the server. */
export async function callModel(req: { system: string; messages: unknown[]; tools: ToolDef[] }): Promise<ModelReply> {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": config.assistant.apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: config.assistant.model,
      max_tokens: 1500,
      system: req.system,
      messages: req.messages,
      tools: req.tools,
    }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) {
    // Log the status only: the response can echo request details.
    throw new Error(`Assistant model request failed with status ${res.status}`);
  }
  return (await res.json()) as ModelReply;
}
