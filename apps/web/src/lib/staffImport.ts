export interface StaffRow {
  firstName: string;
  lastName: string;
  email: string;
  /** Exactly what the file said. The server turns it into a role, and reports anything it does not recognise. */
  role: string;
}

export interface StaffParse {
  rows: StaffRow[];
  fileError?: string;
  /** Rows skipped because every useful cell was empty. */
  blank: number;
  /** True when the file had no role column, so everyone is invited as a teacher. */
  defaultedRole: boolean;
}

export const MAX_STAFF_ROWS = 200;

const norm = (t: unknown) =>
  String(t ?? "")
    .toLowerCase()
    .replace(/[^a-z]+/g, " ")
    .trim();

const HEADERS = {
  first: ["first name", "firstname", "first", "given name", "forename"],
  last: ["last name", "lastname", "last", "surname", "family name"],
  full: ["name", "full name", "fullname", "staff name", "teacher name", "teacher"],
  email: ["email", "e mail", "email address", "e mail address", "mail", "email id"],
  role: ["role", "position", "designation", "job title", "title"],
} as const;

function findColumn(header: string[], names: readonly string[]): number {
  return header.findIndex((h) => names.includes(h));
}

const cell = (row: unknown[], i: number) => (i < 0 ? "" : String(row[i] ?? "").trim());

/** Reads the first sheet of a staff list: a header row, then one person per row. */
export function parseStaffTable(table: unknown[][]): StaffParse {
  const empty = { rows: [], blank: 0, defaultedRole: false };
  const headerAt = table.findIndex((r) => r.some((c) => String(c ?? "").trim() !== ""));
  if (headerAt < 0) return { ...empty, fileError: "The file is empty." };

  const header = table[headerAt].map(norm);
  const first = findColumn(header, HEADERS.first);
  const last = findColumn(header, HEADERS.last);
  const full = findColumn(header, HEADERS.full);
  const email = findColumn(header, HEADERS.email);
  const role = findColumn(header, HEADERS.role);

  if (email < 0) return { ...empty, fileError: 'There is no "Email" column. Add a header row with Email, and either First name and Last name or Name.' };
  if (first < 0 && last < 0 && full < 0) {
    return { ...empty, fileError: 'There is no name column. Add First name and Last name, or a single Name column.' };
  }

  const rows: StaffRow[] = [];
  let blank = 0;
  for (const r of table.slice(headerAt + 1)) {
    let firstName = cell(r, first);
    let lastName = cell(r, last);
    if (!firstName && !lastName) {
      // A single "Name" column: the first word is the first name, the rest is the last name.
      const parts = cell(r, full).split(/\s+/).filter(Boolean);
      firstName = parts[0] ?? "";
      lastName = parts.slice(1).join(" ");
    }
    const mail = cell(r, email);
    const roleText = cell(r, role);
    if (!firstName && !lastName && !mail) {
      blank++;
      continue;
    }
    rows.push({ firstName, lastName, email: mail, role: roleText });
  }

  if (rows.length === 0) return { ...empty, blank, fileError: "There are no people below the header row." };
  if (rows.length > MAX_STAFF_ROWS) {
    return { ...empty, blank, fileError: `The file has ${rows.length} people. Import up to ${MAX_STAFF_ROWS} at a time.` };
  }
  return { rows, blank, defaultedRole: role < 0 };
}

export const STAFF_TEMPLATE: (string | number)[][] = [
  ["First name", "Last name", "Email", "Role"],
  ["Amina", "Sample", "amina.sample@example.com", "Teacher"],
  ["Brian", "Example", "brian.example@example.com", "Head of Department"],
  ["Cynthia", "Demo", "cynthia.demo@example.com", "Exam Officer"],
];
