import type { ComponentDef, MarkStatus, SheetRow } from "./types";

/** Minimal CSV parser: handles quoted fields, escaped quotes, CRLF and a UTF-8 BOM. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inQuotes) {
      if (c === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') inQuotes = false;
      else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ""));
}

/**
 * Spreadsheet programs run a cell that starts with = + - @ (or a tab or return) as a formula, so a
 * learner or staff name typed as "=HYPERLINK(...)" could act when someone opens an export. Text like
 * that gets a leading apostrophe; plain numbers, such as -5 or +254700000000, are left alone.
 */
export function neutraliseFormula(s: string): string {
  if (!/^[=+\-@\t\r]/.test(s)) return s;
  if (/^[+-]?\d+(\.\d+)?$/.test(s)) return s;
  return `'${s}`;
}

/** One CSV cell: formula-safe, and quoted when it holds a comma, quote or line break. Every export goes through this. */
export function csvCell(v: string | number | null): string {
  const s = v === null ? "" : typeof v === "number" ? String(v) : neutraliseFormula(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: (string | number | null)[][]): string {
  return rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
}

/** Largest spreadsheet we will open in the browser, and the most rows we will read from one. */
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export const MAX_UPLOAD_ROWS = 5000;

/** Why a chosen file is refused before or after reading it, or null when it is fine. */
export function uploadProblem(bytes: number, rows = 0): string | null {
  if (bytes > MAX_UPLOAD_BYTES) return "That file is larger than 5 MB. Split it into smaller files and try again.";
  if (rows > MAX_UPLOAD_ROWS) return `That file has more than ${MAX_UPLOAD_ROWS.toLocaleString("en-KE")} rows. Split it into smaller files and try again.`;
  return null;
}

const norm = (s: unknown) => String(s ?? "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");

const ADMISSION_HEADERS = ["admission", "admissionnumber", "admno", "adm", "admissionno", "regno"];
// "level", "P.L" and "P.I" are what schools call the performance level column on their sheets.
const SCORE_HEADERS = ["score", "marks", "mark", "result", "total", "level", "performancelevel", "pl", "pi"];
const STATUS_HEADERS = ["status"];

/** EE, ME, AE, BE, optionally with 1 or 2 (EE1, ME2, ...). */
const LEVEL_PATTERN = /^(EE|ME|AE|BE)[12]?$/i;

const ABSENT_TOKENS = new Set(["a", "abs", "absent"]);
const EXEMPT_TOKENS = new Set(["e", "ex", "exempt", "exempted", "na", "n/a", "nil"]);

export interface ParsedEntry {
  line: number; // 1-based row number in the file, header included
  admissionNumber: string;
  score: number | null;
  status: MarkStatus | null; // null = no value given, leave the learner unchanged
  /** A performance level such as ME1 or EE, when the cell holds a level instead of a number. */
  level?: string;
  /** Raw cell text per paper/CAT, only for subjects that have components. */
  components?: { name: string; value: string }[];
  error?: string;
}

export interface ParseResult {
  entries: ParsedEntry[];
  fileError?: string;
}

/** Turns a table (from CSV or Excel) into entries. The first row must be a header. */
export function parseMarksTable(table: unknown[][], defs: ComponentDef[] = []): ParseResult {
  if (table.length < 2) return { entries: [], fileError: "The file has no data rows" };
  const header = table[0].map(norm);
  const admCol = header.findIndex((h) => ADMISSION_HEADERS.includes(h));
  if (defs.length > 0) return parseComponentTable(table, header, admCol, defs);
  const scoreCol = header.findIndex((h) => SCORE_HEADERS.includes(h));
  const statusCol = header.findIndex((h) => STATUS_HEADERS.includes(h));
  if (admCol === -1) {
    return { entries: [], fileError: 'Could not find an "Admission" column in the first row' };
  }
  if (scoreCol === -1 && statusCol === -1) {
    return { entries: [], fileError: 'Could not find a "Score" (or "Marks") column in the first row' };
  }

  const entries: ParsedEntry[] = [];
  for (let i = 1; i < table.length; i++) {
    const r = table[i];
    const admissionNumber = String(r[admCol] ?? "").trim();
    if (!admissionNumber) continue;

    const rawScore = scoreCol >= 0 ? String(r[scoreCol] ?? "").trim() : "";
    const rawStatus = statusCol >= 0 ? norm(r[statusCol]) : "";
    const entry: ParsedEntry = { line: i + 1, admissionNumber, score: null, status: null };

    // An explicit status column wins; otherwise infer from the score cell.
    if (rawStatus) {
      if (ABSENT_TOKENS.has(rawStatus)) entry.status = "ABSENT";
      else if (EXEMPT_TOKENS.has(rawStatus)) entry.status = "EXEMPT";
      else if (rawStatus === "present") entry.status = "PRESENT";
      else if (rawStatus === "missing") entry.status = "MISSING";
      else entry.error = `Unknown status "${r[statusCol]}"`;
    }
    if (!entry.error && rawScore !== "") {
      const token = norm(rawScore);
      if (ABSENT_TOKENS.has(token)) entry.status = "ABSENT";
      else if (EXEMPT_TOKENS.has(token)) entry.status = "EXEMPT";
      else if (LEVEL_PATTERN.test(rawScore.trim())) {
        entry.level = rawScore.trim().toUpperCase();
        entry.status = "PRESENT";
      } else {
        const n = Number(rawScore.replace(",", "."));
        if (!Number.isFinite(n)) entry.error = `"${rawScore}" is not a number`;
        else {
          entry.score = n;
          entry.status = "PRESENT";
        }
      }
    }
    if (!entry.error && entry.status === "PRESENT" && entry.score === null && !entry.level) {
      entry.error = "Status is present but no score was given";
    }
    entries.push(entry);
  }
  return { entries };
}

function parseComponentTable(table: unknown[][], header: string[], admCol: number, defs: ComponentDef[]): ParseResult {
  if (admCol === -1) return { entries: [], fileError: 'Could not find an "Admission" column in the first row' };
  const cols = defs.map((d) => ({ def: d, col: header.indexOf(norm(d.name)) }));
  const missing = cols.filter((c) => c.col === -1).map((c) => c.def.name);
  if (missing.length === cols.length) {
    return { entries: [], fileError: `Could not find columns named ${defs.map((d) => `"${d.name}"`).join(", ")} in the first row` };
  }
  const entries: ParsedEntry[] = [];
  for (let i = 1; i < table.length; i++) {
    const r = table[i];
    const admissionNumber = String(r[admCol] ?? "").trim();
    if (!admissionNumber) continue;
    entries.push({
      line: i + 1,
      admissionNumber,
      score: null,
      status: null,
      components: cols.filter((c) => c.col !== -1).map((c) => ({ name: c.def.name, value: String(r[c.col] ?? "").trim() })),
    });
  }
  return { entries };
}

export interface ImportIssue {
  line: number;
  admissionNumber: string;
  message: string;
}

export interface ImportUpdate {
  score: number | null;
  status: MarkStatus;
  /** A level from the file, already checked against the exam's scale. */
  level?: string;
  /** Score text per paper/CAT (blank = not entered), for subjects with components. */
  comps?: Record<string, string>;
}

export interface ImportPlan {
  updates: Map<string, ImportUpdate>;
  issues: ImportIssue[];
  blank: number; // rows in the file with no value, left unchanged
}

/** Matches parsed entries to the sheet by admission number and checks them against max marks. */
export function planImport(
  sheet: SheetRow[],
  entries: ParsedEntry[],
  maxMarks: number,
  defs: ComponentDef[] = [],
  /** The levels on the exam's scale (EE1, EE2, ...) when marks are entered by level; undefined when they are typed. */
  levelCodes?: string[],
): ImportPlan {
  const byAdm = new Map(sheet.map((s) => [s.admissionNumber.toLowerCase(), s]));
  const updates: ImportPlan["updates"] = new Map();
  const issues: ImportIssue[] = [];
  const seen = new Set<string>();
  let blank = 0;

  for (const e of entries) {
    const key = e.admissionNumber.toLowerCase();
    if (e.error) {
      issues.push({ line: e.line, admissionNumber: e.admissionNumber, message: e.error });
      continue;
    }
    const row = byAdm.get(key);
    if (!row) {
      issues.push({ line: e.line, admissionNumber: e.admissionNumber, message: "Not in this class and subject" });
      continue;
    }
    if (seen.has(key)) {
      issues.push({ line: e.line, admissionNumber: e.admissionNumber, message: "Appears more than once in the file" });
      continue;
    }
    seen.add(key);

    if (e.components) {
      const out = planComponents(e, defs);
      if (out === "blank") blank++;
      else if (typeof out === "string") issues.push({ line: e.line, admissionNumber: e.admissionNumber, message: out });
      else updates.set(row.studentId, out);
      continue;
    }

    if (e.level) {
      if (!levelCodes) {
        issues.push({ line: e.line, admissionNumber: e.admissionNumber, message: `"${e.level}" is a level, but this subject is marked out of ${maxMarks}. Enter a mark.` });
        continue;
      }
      const code = levelCodes.find((c) => c.toUpperCase() === e.level);
      if (!code) {
        issues.push({ line: e.line, admissionNumber: e.admissionNumber, message: `"${e.level}" is not a level on this scale. Use one of: ${levelCodes.join(", ")}` });
        continue;
      }
      updates.set(row.studentId, { score: null, status: "PRESENT", level: code });
      continue;
    }

    if (e.status === null) {
      blank++;
      continue;
    }
    if (e.status === "PRESENT" && e.score !== null) {
      if (e.score < 0) {
        issues.push({ line: e.line, admissionNumber: e.admissionNumber, message: "Score cannot be negative" });
        continue;
      }
      if (e.score > maxMarks) {
        issues.push({ line: e.line, admissionNumber: e.admissionNumber, message: `Score ${e.score} is above the maximum of ${maxMarks}` });
        continue;
      }
    }
    updates.set(row.studentId, { score: e.status === "PRESENT" ? e.score : null, status: e.status });
  }
  return { updates, issues, blank };
}

/** One learner's paper/CAT cells: all blank, all one token, or numbers within each maximum. */
function planComponents(e: ParsedEntry, defs: ComponentDef[]): "blank" | string | ImportUpdate {
  const cells = e.components ?? [];
  if (cells.every((c) => c.value === "")) return "blank";
  const tokens = cells.filter((c) => c.value !== "").map((c) => norm(c.value));
  const absent = tokens.filter((t) => ABSENT_TOKENS.has(t)).length;
  const exempt = tokens.filter((t) => EXEMPT_TOKENS.has(t)).length;
  if (absent + exempt > 0) {
    const filled = cells.filter((c) => c.value !== "").length;
    if (filled !== defs.length) return "Mark every paper the same when the learner is absent or exempt";
    if (absent === tokens.length) return { score: null, status: "ABSENT" };
    if (exempt === tokens.length) return { score: null, status: "EXEMPT" };
    return "Some papers are absent or exempt and others have scores. Enter 0 for a paper that should count as zero.";
  }
  const comps: Record<string, string> = Object.fromEntries(defs.map((d) => [d.name, ""]));
  for (const c of cells) {
    if (c.value === "") continue;
    const def = defs.find((d) => d.name === c.name);
    const n = Number(c.value.replace(",", "."));
    if (!def || !Number.isFinite(n)) return `${c.name}: "${c.value}" is not a number`;
    if (n < 0) return `${c.name}: score cannot be negative`;
    if (n > def.max) return `${c.name}: ${n} is above the maximum of ${def.max}`;
    comps[c.name] = String(n);
  }
  return { score: null, status: "PRESENT", comps };
}
