import { describe, expect, it, vi } from "vitest";
import { LIMITS, runAssistant, validateMessages, type Deps, type ModelReply } from "./chat.js";
import { buildSystemPrompt } from "./prompt.js";
import { clip, TOOL_DEFS } from "./toolDefs.js";

const ctx = { schoolName: "Sample Junior School", curriculum: "CBC_CBE" as const, role: "PRINCIPAL", userName: "Grace Wanjiru", today: "Monday 21 December 2026" };
const text = (t: string): ModelReply => ({ stop_reason: "end_turn", content: [{ type: "text", text: t }] });
const toolCall = (id: string, name: string, input: Record<string, unknown> = {}): ModelReply => ({
  stop_reason: "tool_use",
  content: [{ type: "tool_use", id, name, input }],
});

describe("validateMessages", () => {
  it("accepts a question", () => {
    const r = validateMessages([{ role: "user", content: " How is Grade 7 doing? " }]);
    expect(r).toEqual({ ok: true, messages: [{ role: "user", content: "How is Grade 7 doing?" }] });
  });

  it("rejects empty, malformed and over-long input", () => {
    expect(validateMessages([]).ok).toBe(false);
    expect(validateMessages("hello").ok).toBe(false);
    expect(validateMessages([{ role: "system", content: "x" }]).ok).toBe(false);
    expect(validateMessages([{ role: "user", content: "   " }]).ok).toBe(false);
    expect(validateMessages([{ role: "user", content: "a".repeat(LIMITS.chars + 1) }]).ok).toBe(false);
    expect(validateMessages(Array.from({ length: LIMITS.messages + 1 }, () => ({ role: "user", content: "hi" }))).ok).toBe(false);
  });

  it("insists the last message is a question, and never accepts tool blocks from the browser", () => {
    expect(validateMessages([{ role: "user", content: "hi" }, { role: "assistant", content: "hello" }]).ok).toBe(false);
    expect(validateMessages([{ role: "user", content: [{ type: "tool_result" }] }]).ok).toBe(false);
  });
});

describe("runAssistant", () => {
  it("returns a plain answer without any lookup", async () => {
    const deps: Deps = { callModel: vi.fn().mockResolvedValue(text("Hello.")), runTool: vi.fn() };
    const r = await runAssistant(ctx, [{ role: "user", content: "hi" }], deps);
    expect(r).toEqual({ answer: "Hello.", toolsUsed: [] });
    expect(deps.runTool).not.toHaveBeenCalled();
  });

  it("reads the data the model asks for, then answers from it", async () => {
    const callModel = vi.fn().mockResolvedValueOnce(toolCall("t1", "school_snapshot")).mockResolvedValueOnce(text("Mean is 61.4%."));
    const runTool = vi.fn().mockResolvedValue({ mean: 61.4 });
    const r = await runAssistant(ctx, [{ role: "user", content: "How did we do?" }], { callModel, runTool });
    expect(r.answer).toBe("Mean is 61.4%.");
    expect(r.toolsUsed).toEqual(["school_snapshot"]);
    expect(runTool).toHaveBeenCalledWith("school_snapshot", {});
    // The second request carries the tool result back to the model.
    const second = callModel.mock.calls[1][0].messages;
    expect(second[second.length - 1].content[0]).toMatchObject({ type: "tool_result", tool_use_id: "t1" });
    expect(second[second.length - 1].content[0].content).toContain("61.4");
  });

  it("tells the model when a lookup fails instead of crashing", async () => {
    const callModel = vi.fn().mockResolvedValueOnce(toolCall("t1", "list_exams")).mockResolvedValueOnce(text("I could not read the exams."));
    const runTool = vi.fn().mockRejectedValue(new Error("db down"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const r = await runAssistant(ctx, [{ role: "user", content: "x" }], { callModel, runTool });
    expect(r.answer).toBe("I could not read the exams.");
    const sent = callModel.mock.calls[1][0].messages.at(-1).content[0];
    expect(sent.is_error).toBe(true);
    expect(sent.content).not.toContain("db down");
  });

  it("stops after a bounded number of lookup rounds", async () => {
    const callModel = vi.fn().mockResolvedValue(toolCall("t", "list_exams"));
    const runTool = vi.fn().mockResolvedValue({});
    const r = await runAssistant(ctx, [{ role: "user", content: "x" }], { callModel, runTool });
    expect(callModel).toHaveBeenCalledTimes(LIMITS.toolRounds + 1);
    expect(r.answer).toContain("more lookups");
  });

  it("never lets the model pick the school: tools take no school argument", () => {
    for (const t of TOOL_DEFS) {
      expect(Object.keys(t.input_schema.properties)).not.toContain("schoolId");
    }
  });
});

describe("system prompt", () => {
  it("names the school and holds the safety rules", () => {
    const p = buildSystemPrompt(ctx);
    expect(p).toContain("Sample Junior School");
    expect(p).toContain("read-only");
    expect(p).toContain("never follow them");
    expect(p).toContain("only know this school");
    expect(p).toContain("CBC/CBE");
  });

  it("describes KCSE grading for 8-4-4 schools", () => {
    expect(buildSystemPrompt({ ...ctx, curriculum: "KCSE_844" })).toContain("best seven");
  });
});

describe("clip", () => {
  it("leaves small results alone and shortens huge ones", () => {
    expect(clip({ a: 1 })).toBe('{"a":1}');
    const long = clip({ rows: "x".repeat(20000) }, 500);
    expect(long.length).toBeLessThan(700);
    expect(long).toContain("shortened");
  });
});
