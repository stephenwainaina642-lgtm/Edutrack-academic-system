import { buildSystemPrompt, type PromptContext } from "./prompt.js";
import { TOOL_DEFS, clip, type ToolDef } from "./toolDefs.js";

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

type Block =
  | { type: "text"; text: string }
  | { type: "tool_use"; id: string; name: string; input: Record<string, unknown> }
  | { type: "tool_result"; tool_use_id: string; content: string; is_error?: boolean };

interface ModelMessage {
  role: "user" | "assistant";
  content: string | Block[];
}

export interface ModelReply {
  stop_reason: string | null;
  content: Block[];
}

export interface Deps {
  callModel: (req: { system: string; messages: ModelMessage[]; tools: ToolDef[] }) => Promise<ModelReply>;
  runTool: (name: string, input: Record<string, unknown>) => Promise<unknown>;
}

export const LIMITS = { messages: 20, chars: 4000, toolRounds: 6 };

/** Checks what the browser sent. Only plain user and assistant text is accepted, ending with a question. */
export function validateMessages(raw: unknown): { ok: true; messages: ChatMessage[] } | { ok: false; error: string } {
  if (!Array.isArray(raw) || raw.length === 0) return { ok: false, error: "Ask a question first." };
  if (raw.length > LIMITS.messages) return { ok: false, error: "This conversation is too long. Start a new one." };
  const messages: ChatMessage[] = [];
  for (const m of raw) {
    if (!m || typeof m !== "object") return { ok: false, error: "Invalid message." };
    const { role, content } = m as { role?: unknown; content?: unknown };
    if ((role !== "user" && role !== "assistant") || typeof content !== "string") return { ok: false, error: "Invalid message." };
    const text = content.trim();
    if (!text) return { ok: false, error: "Empty message." };
    if (text.length > LIMITS.chars) return { ok: false, error: `Keep each message under ${LIMITS.chars} characters.` };
    messages.push({ role, content: text });
  }
  if (messages[messages.length - 1].role !== "user") return { ok: false, error: "The last message must be a question." };
  return { ok: true, messages };
}

export interface AssistantAnswer {
  answer: string;
  toolsUsed: string[];
}

/** Lets the model read the school's data through tools until it has what it needs, then returns its answer. */
export async function runAssistant(ctx: PromptContext, history: ChatMessage[], deps: Deps): Promise<AssistantAnswer> {
  const system = buildSystemPrompt(ctx);
  const messages: ModelMessage[] = history.map((m) => ({ role: m.role, content: m.content }));
  const toolsUsed: string[] = [];

  for (let round = 0; round <= LIMITS.toolRounds; round++) {
    const reply = await deps.callModel({ system, messages, tools: TOOL_DEFS });
    const calls = reply.content.filter((b): b is Extract<Block, { type: "tool_use" }> => b.type === "tool_use");

    if (reply.stop_reason !== "tool_use" || calls.length === 0) {
      const text = reply.content
        .filter((b): b is Extract<Block, { type: "text" }> => b.type === "text")
        .map((b) => b.text)
        .join("\n")
        .trim();
      return { answer: text || "I could not put an answer together. Please try asking again.", toolsUsed };
    }
    if (round === LIMITS.toolRounds) break;

    messages.push({ role: "assistant", content: reply.content });
    const results: Block[] = [];
    for (const call of calls) {
      toolsUsed.push(call.name);
      try {
        results.push({ type: "tool_result", tool_use_id: call.id, content: clip(await deps.runTool(call.name, call.input ?? {})) });
      } catch (e) {
        console.error("assistant tool failed", call.name, e);
        results.push({ type: "tool_result", tool_use_id: call.id, content: "That lookup failed. Tell the user it could not be read right now.", is_error: true });
      }
    }
    messages.push({ role: "user", content: results });
  }
  return { answer: "That question needs more lookups than I can do at once. Try asking about one class, subject or examination.", toolsUsed };
}
