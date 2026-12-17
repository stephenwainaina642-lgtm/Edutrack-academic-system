import { useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { Empty, Field, Notice } from "../components/ui";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { downloadCsv, safeFilename } from "../lib/download";
import { errorMessage, useExams, useFetch, useSetup } from "../lib/hooks";
import { parseCsv, parseMarksTable, planImport, toCsv, type ImportIssue } from "../lib/marksImport";
import type { Assignment, MarkStatus, SheetResponse, SheetRow } from "../lib/types";

interface EditRow {
  studentId: string;
  admissionNumber: string;
  name: string;
  stream: string;
  score: string; // text while typing
  status: MarkStatus;
  origScore: string;
  origStatus: MarkStatus;
  serverError?: string;
}

const STATUSES: { value: MarkStatus; label: string }[] = [
  { value: "PRESENT", label: "Present" },
  { value: "ABSENT", label: "Absent" },
  { value: "EXEMPT", label: "Exempt" },
  { value: "MISSING", label: "Not entered" },
];

const toEdit = (r: SheetRow): EditRow => {
  const score = r.score === null ? "" : String(r.score);
  return {
    studentId: r.studentId,
    admissionNumber: r.admissionNumber,
    name: r.name,
    stream: r.stream,
    score,
    status: r.status,
    origScore: score,
    origStatus: r.status,
  };
};

function localError(r: EditRow, max: number): string | null {
  if (r.status !== "PRESENT") return null;
  if (r.score.trim() === "") return "Enter a score";
  const n = Number(r.score);
  if (!Number.isFinite(n)) return "Not a number";
  if (n < 0) return "Cannot be negative";
  if (n > max) return `Above maximum of ${max}`;
  return null;
}

const isDirty = (r: EditRow) => r.status !== r.origStatus || (r.status === "PRESENT" && r.score !== r.origScore);

export function Marks() {
  const { user } = useAuth();
  const isTeacher = user?.role === "TEACHER";
  const exams = useExams();
  const setup = useSetup();
  const mine = useFetch<{ assignments: Assignment[] }>(isTeacher ? "/setup/my-assignments" : null);

  const [examId, setExamId] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [streamId, setStreamId] = useState("");

  const openExams = useMemo(
    () => (exams.data?.exams ?? []).filter((e) => e.status === "OPEN" || e.status === "MARKING"),
    [exams.data],
  );
  const exam = openExams.find((e) => e.id === examId);

  // Subjects a teacher may enter marks for, or every subject in the exam for managers.
  const subjectOptions = useMemo(() => {
    if (!exam) return [];
    if (!isTeacher) return exam.subjects;
    const allowed = new Set((mine.data?.assignments ?? []).map((a) => a.subjectId));
    return exam.subjects.filter((s) => allowed.has(s.subjectId));
  }, [exam, isTeacher, mine.data]);
  const examSubject = subjectOptions.find((s) => s.id === subjectId);

  const streamOptions = useMemo(() => {
    const all = (setup.data?.classLevels ?? []).flatMap((c) => c.streams.map((s) => ({ id: s.id, label: `${c.name} ${s.name}` })));
    if (!isTeacher) return all;
    const allowed = new Set(
      (mine.data?.assignments ?? []).filter((a) => a.subjectId === examSubject?.subjectId).map((a) => a.streamId),
    );
    return all.filter((s) => allowed.has(s.id));
  }, [setup.data, isTeacher, mine.data, examSubject]);

  useEffect(() => {
    if (!examId && openExams.length > 0) setExamId(openExams[0].id);
  }, [openExams, examId]);
  useEffect(() => {
    if (!subjectOptions.some((s) => s.id === subjectId)) setSubjectId(subjectOptions[0]?.id ?? "");
  }, [subjectOptions, subjectId]);
  useEffect(() => {
    if (!streamOptions.some((s) => s.id === streamId)) setStreamId(streamOptions[0]?.id ?? "");
  }, [streamOptions, streamId]);

  const sheetPath = examSubject && streamId ? `/marks/${examSubject.id}?streamId=${streamId}` : null;
  const sheet = useFetch<SheetResponse>(sheetPath);

  const [rows, setRows] = useState<EditRow[]>([]);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error" | "info"; text: string } | null>(null);
  const [importReport, setImportReport] = useState<{ applied: number; blank: number; issues: ImportIssue[] } | null>(null);

  useEffect(() => {
    setRows(sheet.data ? sheet.data.sheet.map(toEdit) : []);
    setMessage(null);
    setImportReport(null);
  }, [sheet.data]);

  const max = sheet.data?.examSubject.maxMarks ?? 100;
  const dirty = rows.filter(isDirty);
  const invalid = rows.filter((r) => isDirty(r) && localError(r, max));

  useEffect(() => {
    if (dirty.length === 0) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty.length]);

  const counts = useMemo(() => {
    const c = { PRESENT: 0, ABSENT: 0, EXEMPT: 0, MISSING: 0 };
    rows.forEach((r) => (c[r.status] += 1));
    return c;
  }, [rows]);

  function patch(studentId: string, change: Partial<EditRow>) {
    setRows((rs) => rs.map((r) => (r.studentId === studentId ? { ...r, ...change, serverError: undefined } : r)));
  }

  function onScore(r: EditRow, value: string) {
    if (value.trim() === "") patch(r.studentId, { score: "", status: r.status === "PRESENT" ? "MISSING" : r.status });
    else patch(r.studentId, { score: value, status: "PRESENT" });
  }

  function onStatus(r: EditRow, status: MarkStatus) {
    patch(r.studentId, { status, score: status === "PRESENT" ? r.score : "" });
  }

  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const next = e.currentTarget.closest("tr")?.nextElementSibling?.querySelector<HTMLInputElement>("input");
    next?.focus();
    next?.select();
  }

  async function save() {
    if (!examSubject) return;
    setSaving(true);
    setMessage(null);
    try {
      const entries = dirty.map((r) => ({
        studentId: r.studentId,
        status: r.status,
        score: r.status === "PRESENT" ? Number(r.score) : null,
      }));
      const res = await api<{ saved: number; rejected: { studentId: string; error: string }[] }>(
        `/marks/${examSubject.id}`,
        { method: "PUT", body: JSON.stringify({ entries }) },
      );
      const rejected = new Map(res.rejected.map((r) => [r.studentId, r.error]));
      setRows((rs) =>
        rs.map((r) => {
          if (!isDirty(r)) return r;
          const err = rejected.get(r.studentId);
          if (err) return { ...r, serverError: err };
          return { ...r, origScore: r.score, origStatus: r.status };
        }),
      );
      setMessage(
        res.rejected.length
          ? { kind: "error", text: `Saved ${res.saved}. ${res.rejected.length} could not be saved - see the highlighted rows.` }
          : { kind: "ok", text: `Saved ${res.saved} ${res.saved === 1 ? "entry" : "entries"}.` },
      );
    } catch (e) {
      setMessage({ kind: "error", text: errorMessage(e) });
    } finally {
      setSaving(false);
    }
  }

  async function onFile(file: File | undefined) {
    if (!file || !sheet.data) return;
    setMessage(null);
    setImportReport(null);
    try {
      let table: unknown[][];
      if (/\.xlsx$/i.test(file.name)) {
        const { default: readXlsxFile } = await import("read-excel-file");
        table = await readXlsxFile(file);
      } else if (/\.(csv|txt)$/i.test(file.name)) {
        table = parseCsv(await file.text());
      } else {
        setMessage({ kind: "error", text: "Please choose an .xlsx or .csv file." });
        return;
      }
      const parsed = parseMarksTable(table);
      if (parsed.fileError) {
        setMessage({ kind: "error", text: parsed.fileError });
        return;
      }
      const plan = planImport(
        rows.map((r) => ({ studentId: r.studentId, admissionNumber: r.admissionNumber, name: r.name, stream: r.stream, score: null, status: r.status })),
        parsed.entries,
        max,
      );
      setRows((rs) =>
        rs.map((r) => {
          const u = plan.updates.get(r.studentId);
          return u ? { ...r, status: u.status, score: u.score === null ? "" : String(u.score), serverError: undefined } : r;
        }),
      );
      setImportReport({ applied: plan.updates.size, blank: plan.blank, issues: plan.issues });
      setMessage({ kind: "info", text: `Loaded ${plan.updates.size} rows from ${file.name}. Review them, then press Save.` });
    } catch (e) {
      setMessage({ kind: "error", text: `Could not read that file: ${errorMessage(e)}` });
    }
  }

  function downloadTemplate() {
    if (!sheet.data) return;
    const csv = toCsv([["admission", "name", "score"], ...rows.map((r) => [r.admissionNumber, r.name, r.status === "PRESENT" ? r.score : ""])]);
    downloadCsv(safeFilename(`marks ${exam?.name ?? ""} ${sheet.data.examSubject.subject}`) + ".csv", csv);
  }

  if (exams.loading || setup.loading) return <p className="muted">Loading...</p>;
  if (exams.error) return <Notice>{exams.error}</Notice>;

  return (
    <>
      <h2>Marks entry</h2>
      {openExams.length === 0 ? (
        <Empty>No exam is open for marking. An exam officer needs to open one under Exams.</Empty>
      ) : (
        <div className="toolbar">
          <Field label="Exam">
            <select value={examId} onChange={(e) => setExamId(e.target.value)}>
              {openExams.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name} ({e.term.name} {e.term.academicYear.name})
                </option>
              ))}
            </select>
          </Field>
          <Field label="Subject">
            <select value={subjectId} onChange={(e) => setSubjectId(e.target.value)} disabled={subjectOptions.length === 0}>
              {subjectOptions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.subject.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Class">
            <select value={streamId} onChange={(e) => setStreamId(e.target.value)} disabled={streamOptions.length === 0}>
              {streamOptions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </Field>
        </div>
      )}

      {isTeacher && openExams.length > 0 && subjectOptions.length === 0 && (
        <Empty>You are not assigned to any subject in this exam. Ask the principal to assign you under Setup.</Empty>
      )}

      {message && <Notice kind={message.kind}>{message.text}</Notice>}
      {sheet.error && <Notice>{sheet.error}</Notice>}

      {sheet.data && (
        <>
          <div className="toolbar between">
            <div className="muted">
              {sheet.data.examSubject.subject} · out of {max} · {counts.PRESENT} entered, {counts.ABSENT} absent, {counts.EXEMPT} exempt,{" "}
              {counts.MISSING} to do
            </div>
            <div className="row">
              <button className="ghost" onClick={downloadTemplate}>
                Download sheet (CSV)
              </button>
              <label className="button ghost">
                Import Excel / CSV
                <input type="file" accept=".xlsx,.csv,.txt" hidden onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />
              </label>
              <button onClick={save} disabled={saving || dirty.length === 0 || invalid.length > 0}>
                {saving ? "Saving..." : dirty.length ? `Save ${dirty.length} change${dirty.length === 1 ? "" : "s"}` : "Saved"}
              </button>
            </div>
          </div>

          <div className="progress" aria-label="Entry progress">
            <span style={{ width: `${rows.length ? ((rows.length - counts.MISSING) / rows.length) * 100 : 0}%` }} />
          </div>

          {importReport && importReport.issues.length > 0 && (
            <Notice kind="error">
              <strong>{importReport.issues.length} rows in the file were skipped:</strong>
              <ul className="plain">
                {importReport.issues.slice(0, 15).map((i) => (
                  <li key={`${i.line}-${i.admissionNumber}`}>
                    Line {i.line}, {i.admissionNumber}: {i.message}
                  </li>
                ))}
                {importReport.issues.length > 15 && <li>...and {importReport.issues.length - 15} more</li>}
              </ul>
            </Notice>
          )}

          {rows.length === 0 ? (
            <Empty>No learners found for this class.</Empty>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Adm no</th>
                    <th>Name</th>
                    <th className="num">Score / {max}</th>
                    <th>Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const err = r.serverError ?? (isDirty(r) ? localError(r, max) : null);
                    return (
                      <tr key={r.studentId} className={err ? "row-error" : isDirty(r) ? "row-dirty" : ""}>
                        <td>{r.admissionNumber}</td>
                        <td>{r.name}</td>
                        <td className="num">
                          <input
                            className="score"
                            inputMode="decimal"
                            value={r.score}
                            disabled={r.status === "ABSENT" || r.status === "EXEMPT"}
                            onChange={(e) => onScore(r, e.target.value)}
                            onKeyDown={onKey}
                            aria-label={`Score for ${r.name}`}
                          />
                        </td>
                        <td>
                          <select value={r.status} onChange={(e) => onStatus(r, e.target.value as MarkStatus)} aria-label={`Status for ${r.name}`}>
                            {STATUSES.map((s) => (
                              <option key={s.value} value={s.value}>
                                {s.label}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="error-cell">{err}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <p className="muted small">
            Tip: type a score and press Enter to jump to the next learner. A score of 0 is a real mark; use Absent or Exempt for learners who did not sit or do not take the subject.
          </p>
        </>
      )}
    </>
  );
}
