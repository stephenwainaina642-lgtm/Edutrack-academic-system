import { describe, expect, it } from "vitest";
import { MAX_STAFF_ROWS, parseStaffTable } from "./staffImport";

describe("parseStaffTable", () => {
  it("reads first name, last name, email and role", () => {
    const r = parseStaffTable([
      ["First name", "Last name", "Email", "Role"],
      ["Amina", "Sample", "amina@example.com", "Teacher"],
      ["Brian", "Example", "brian@example.com", "HOD"],
    ]);
    expect(r.fileError).toBeUndefined();
    expect(r.rows).toEqual([
      { firstName: "Amina", lastName: "Sample", email: "amina@example.com", role: "Teacher" },
      { firstName: "Brian", lastName: "Example", email: "brian@example.com", role: "HOD" },
    ]);
    expect(r.defaultedRole).toBe(false);
  });

  it("accepts other common headings in any order", () => {
    const r = parseStaffTable([
      ["E-mail Address", "Surname", "Forename", "Position"],
      ["c@example.com", "Demo", "Cynthia", "Exam Officer"],
    ]);
    expect(r.rows[0]).toEqual({ firstName: "Cynthia", lastName: "Demo", email: "c@example.com", role: "Exam Officer" });
  });

  it("splits a single Name column at the first space", () => {
    const r = parseStaffTable([
      ["Name", "Email"],
      ["Amina Wanjiru Sample", "a@example.com"],
      ["Madonna", "m@example.com"],
    ]);
    expect(r.rows[0]).toMatchObject({ firstName: "Amina", lastName: "Wanjiru Sample" });
    expect(r.rows[1]).toMatchObject({ firstName: "Madonna", lastName: "" });
  });

  it("flags a file with no role column so everyone becomes a teacher", () => {
    const r = parseStaffTable([
      ["First name", "Last name", "Email"],
      ["A", "B", "a@example.com"],
    ]);
    expect(r.defaultedRole).toBe(true);
    expect(r.rows[0].role).toBe("");
  });

  it("skips blank rows and tolerates blank lines above the header and non-text cells", () => {
    const r = parseStaffTable([
      [null, null],
      ["First name", "Last name", "Email", "Role"],
      ["", "", "", ""],
      ["A", "B", "a@example.com", null],
      [null, null, null, null],
    ]);
    expect(r.rows).toHaveLength(1);
    expect(r.blank).toBe(2);
    expect(r.rows[0].role).toBe("");
  });

  it("keeps rows with missing details so the server can say what is wrong with them", () => {
    const r = parseStaffTable([
      ["First name", "Last name", "Email"],
      ["A", "B", ""],
    ]);
    expect(r.rows).toEqual([{ firstName: "A", lastName: "B", email: "", role: "" }]);
  });

  it("explains a file that cannot be read", () => {
    expect(parseStaffTable([]).fileError).toMatch(/empty/i);
    expect(parseStaffTable([["First name", "Last name"], ["A", "B"]]).fileError).toMatch(/Email/);
    expect(parseStaffTable([["Email"], ["a@example.com"]]).fileError).toMatch(/name column/);
    expect(parseStaffTable([["Name", "Email"]]).fileError).toMatch(/no people/i);
  });

  it("refuses an oversized list", () => {
    const table: unknown[][] = [["Name", "Email"]];
    for (let i = 0; i <= MAX_STAFF_ROWS; i++) table.push([`P${i} X`, `p${i}@example.com`]);
    expect(parseStaffTable(table).fileError).toMatch(/up to 200/);
  });
});
