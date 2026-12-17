import type { MarkStatus, SheetRow } from "./types";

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

export function toCsv(rows: (string | number | null)[][]): string {
  const esc = (v: string | number | null) => {
    const s = v === null ? "" : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map((r) => r.map(esc).join(",")).join("\r\n");
}

const norm = (s: unknown) => String(s ?? "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");

const ADMISSION_HEADERS = ["admission", "admissionnumber", "admno", "adm", "admissionno", "regno"];
const SCORE_HEADERS = ["score", "marks", "mark", "result", "total"];
const STATUS_HEADERS = ["status"];

const ABSENT_TOKENS = new Set(["a", "abs", "absent"]);
const EXEMPT_TOKENS = new Set(["e", "ex", "exempt", "exempted", "na", "n/a", "nil"]);

export interface ParsedEntry {
  line: number; // 1-based row number in the file, header included
  admissionNumber: string;
  score: number | null;
  status: MarkStatus | null; // null = no value given, leave the learner unchanged
  error?: string;
}

export interface ParseResult {
  entries: ParsedEntry[];
  fileError?: string;
}

/** Turns a table (from CSV or Excel) into entries. The first row must be a header. */
export function parseMarksTable(table: unknown[][]): ParseResult {
  if (table.length < 2) return { entries: [], fileError: "The file has no data rows" };
  const header = table[0].map(norm);
  const admCol = header.findIndex((h) => ADMISSION_HEADERS.includes(h));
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
      else {
        const n = Number(rawScore.replace(",", "."));
        if (!Number.isFinite(n)) entry.error = `"${rawScore}" is not a number`;
        else {
          entry.score = n;
          entry.status = "PRESENT";
        }
      }
    }
    if (!entry.error && entry.status === "PRESENT" && entry.score === null) {
      entry.error = "Status is present but no score was given";
    }
    entries.push(entry);
  }
  return { entries };
}

export interface ImportIssue {
  line: number;
  admissionNumber: string;
  message: string;
}

export interface ImportPlan {
  updates: Map<string, { score: number | null; status: MarkStatus }>;
  issues: ImportIssue[];
  blank: number; // rows in the file with no value, left unchanged
}

/** Matches parsed entries to the sheet by admission number and checks them against max marks. */
export function planImport(sheet: SheetRow[], entries: ParsedEntry[], maxMarks: number): ImportPlan {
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
