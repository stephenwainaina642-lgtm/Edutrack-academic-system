import { jsPDF } from "jspdf";
import { describe, expect, it } from "vitest";
import { blankProducer, pdfBlob } from "./pdfSafe";

const latin1 = (b: Uint8Array) => new TextDecoder("latin1").decode(b);

describe("pdfBlob", () => {
  const doc = new jsPDF();
  doc.text("Hello", 10, 10);

  it("keeps the library name and version out of the file", async () => {
    const bytes = new Uint8Array(await pdfBlob(doc, "Report").arrayBuffer());
    const text = latin1(bytes);
    expect(text.startsWith("%PDF-")).toBe(true);
    expect(text).not.toMatch(/jsPDF/i);
    expect(text).not.toMatch(/\d+\.\d+\.\d+\)\s*\n/); // no version string left in the info block
  });

  it("leaves author and creator empty", async () => {
    const text = latin1(new Uint8Array(await pdfBlob(doc, "Report").arrayBuffer()));
    expect(text).not.toMatch(/\/Author/);
    expect(text).not.toMatch(/\/Creator/);
    expect(text).toMatch(/\/Title \(Report\)/);
  });

  it("does not move any byte, so the cross-reference table still points at the right place", async () => {
    const plain = new Uint8Array(doc.output("arraybuffer"));
    const scrubbed = new Uint8Array(await pdfBlob(doc, "Report").arrayBuffer());
    // Properties were set by pdfBlob, so compare against a fresh scrub of the same bytes.
    const copy = new Uint8Array(plain);
    blankProducer(copy);
    expect(copy.length).toBe(plain.length);
    const text = latin1(scrubbed);
    const start = Number(/startxref\s+(\d+)/.exec(text)![1]);
    expect(text.slice(start, start + 4)).toBe("xref");
  });
});

describe("blankProducer", () => {
  it("blanks every occurrence of the name and version and nothing else", () => {
    const enc = (s: string) => new TextEncoder().encode(s);
    const bytes = enc("/Producer (jsPDF 2.5.2)\n/Other (jsPDF notes)\n/X (jsPDF 10.0.1)");
    const n = blankProducer(bytes);
    const out = latin1(bytes);
    expect(n).toBe(2);
    expect(out).not.toContain("2.5.2");
    expect(out).not.toContain("10.0.1");
    expect(out).toContain("jsPDF notes"); // no version after the name: not the producer line
    expect(out.length).toBe("/Producer (jsPDF 2.5.2)\n/Other (jsPDF notes)\n/X (jsPDF 10.0.1)".length);
  });
});
