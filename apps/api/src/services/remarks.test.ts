import { describe, expect, it } from "vitest";
import { bandOf, stableIndex, subjectRemark, suggestFacilitatorRemark, termWord, titleCase } from "./remarks.js";

describe("bandOf", () => {
  it("reads the band from a level", () => {
    expect(bandOf("EE1")).toBe("EE");
    expect(bandOf("me2")).toBe("ME");
    expect(bandOf("AE")).toBe("AE");
    expect(bandOf("BE2")).toBe("BE");
    expect(bandOf("A-")).toBeNull();
    expect(bandOf(null)).toBeNull();
  });
});

describe("subjectRemark", () => {
  it("is stable for the same learner and subject", () => {
    expect(subjectRemark("ME1", "s1|MAT")).toBe(subjectRemark("ME1", "s1|MAT"));
  });
  it("matches the band and is empty for other scales", () => {
    expect(subjectRemark("BE2", "x")).toMatch(/support|guidance|attention/i);
    expect(subjectRemark("EE1", "x")).toMatch(/outstanding|excellent|very good|commendable/i);
    expect(subjectRemark("B+", "x")).toBe("");
    expect(subjectRemark(null, "x")).toBe("");
  });
  it("varies the wording across learners rather than repeating one line", () => {
    const seen = new Set(Array.from({ length: 40 }, (_, i) => subjectRemark("ME1", `learner${i}|ENG`)));
    expect(seen.size).toBeGreaterThan(1);
  });
});

describe("stableIndex", () => {
  it("stays inside the range", () => {
    for (let i = 0; i < 200; i++) {
      const n = stableIndex(`k${i}`, 4);
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThan(4);
    }
  });
});

describe("titleCase", () => {
  it("converts capitals but respects names already in mixed case", () => {
    expect(titleCase("LUCKY")).toBe("Lucky");
    expect(titleCase("KING'OSCAR")).toBe("King'Oscar");
    expect(titleCase("MARY-ANN")).toBe("Mary-Ann");
    expect(titleCase("McDonald")).toBe("McDonald");
  });
});

describe("suggestFacilitatorRemark", () => {
  const subjects = [
    { name: "Mathematics", level: "AE2", percent: 22 },
    { name: "English", level: "ME1", percent: 66 },
    { name: "Creative Arts and Sports", level: "EE2", percent: 84 },
  ];
  it("names a strength and a weakness", () => {
    const r = suggestFacilitatorRemark("AMINA", "ME1", subjects);
    expect(r).toContain("Amina has met expectations");
    expect(r).toContain("Creative Arts and Sports is a particular strength.");
    expect(r).toContain("Extra support in Mathematics is strongly recommended.");
  });
  it("does not praise a strength for a learner who is below expectations overall", () => {
    const r = suggestFacilitatorRemark("Sam", "BE1", subjects);
    expect(r).toContain("needs close support");
    expect(r).not.toContain("particular strength");
  });
  it("skips strength and weakness when every area is alike", () => {
    const flat = [
      { name: "A", level: "ME1", percent: 60 },
      { name: "B", level: "ME1", percent: 60 },
    ];
    const r = suggestFacilitatorRemark("Zed", "ME1", flat);
    expect(r).not.toContain("strength");
    expect(r).not.toContain("support in");
  });
  it("returns nothing when there is no overall level", () => {
    expect(suggestFacilitatorRemark("Zed", null, subjects)).toBe("");
  });
});

describe("termWord", () => {
  it("spells term numbers", () => {
    expect(termWord("Term 3")).toBe("Three");
    expect(termWord("term 1")).toBe("One");
    expect(termWord("Mid-year")).toBe("Mid-year");
  });
});
