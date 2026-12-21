import { describe, expect, it } from "vitest";
import { parseInline, parseMarkdown } from "./markdown";

describe("parseInline", () => {
  it("marks bold runs", () => {
    expect(parseInline("Mean is **61.4%** overall")).toEqual([
      { text: "Mean is ", bold: false },
      { text: "61.4%", bold: true },
      { text: " overall", bold: false },
    ]);
  });
  it("leaves plain text alone", () => {
    expect(parseInline("plain")).toEqual([{ text: "plain", bold: false }]);
  });
});

describe("parseMarkdown", () => {
  it("joins wrapped lines into a paragraph and splits on blank lines", () => {
    const b = parseMarkdown("First line\ncontinues here.\n\nSecond paragraph.");
    expect(b).toHaveLength(2);
    expect(b[0]).toMatchObject({ type: "p" });
  });

  it("groups list items", () => {
    const b = parseMarkdown("Try:\n- Remedial lessons\n- Peer groups\n\n1. Meet parents\n2. Review timetable");
    expect(b.map((x) => x.type)).toEqual(["p", "ul", "ol"]);
    expect((b[1] as { items: unknown[] }).items).toHaveLength(2);
    expect((b[2] as { items: unknown[] }).items).toHaveLength(2);
  });

  it("shows headings as bold lines and never produces markup", () => {
    const b = parseMarkdown("## Summary\n<script>alert(1)</script>");
    expect(b[0]).toEqual({ type: "p", inline: [{ text: "Summary", bold: true }] });
    expect(JSON.stringify(b[1])).toContain("<script>");
    expect(b[1].type).toBe("p");
  });
});
