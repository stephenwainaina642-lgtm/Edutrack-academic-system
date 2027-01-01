import { useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { examLabel } from "../lib/examLabel";
import { Empty, Field, Notice } from "../components/ui";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { downloadCsv, safeFilename } from "../lib/download";
import { errorMessage, useExams, useFetch, useSetup } from "../lib/hooks";
import { parseCsv, parseMarksTable, planImport, toCsv, uploadProblem, type ImportIssue } from "../lib/marksImport";
import type { Assignment, ComponentDef, MarkStatus, SheetResponse, SheetRow } from "../lib/types";

interface EditRow {
  studentId: string;
  admissionNumber: string;
  name: string;
  stream: string;
  score: string; // text while typing (subjects without papers)
  status: MarkStatus;
  comps: Record<string, string>; // text per paper/CAT (subjects with papers)
  origScore: string;
  origStatus: MarkStatus;
  origComps: Record<string, string>;
  /** Early years: the learner's level (EE, ME, AE, BE) instead of a typed mark. */
  levelMode: boolean;
  level: string;
  origLevel: string;
  serverError?: string;
}

type LevelDef = NonNullable<SheetResponse["examSubject"]["levels"]>[number];

/** The level a stored mark falls in, so a level saved earlier shows up again as the same level. */
function levelOf(score: number, max: number, levels: LevelDef[]): string {
  if (!(max > 0) || !Number.isFinite(score)) return "";
  const percent = (score / max) * 100;
  const sorted = [...levels].sort((a, b) => b.minPercent - a.minPercent);
  return (sorted.find((l) => percent >= l.minPercent) ?? sorted[sorted.length - 1])?.grade ?? "";
}

const STATUSES: { value: MarkStatus; label: string }[] = [
  { value: "PRESENT", label: "Present" },
  { value: "ABSENT", label: "Absent" },
  { value: "EXEMPT", label: "Exempt" },
  { value: "MISSING", label: "Not entered" },
];

const blankComps = (defs: ComponentDef[]) => Object.fromEntries(defs.map((d) => [d.name, ""]));
const filled = (v: string) => v.trim() !== "";

function toEdit(r: SheetRow, defs: ComponentDef[], levels: LevelDef[] | null, max: number): EditRow {
  const score = r.score === null ? "" : String(r.score);
  const comps = blankComps(defs);
  for (const c of r.components ?? []) {
    if (c.name in comps && c.status === "PRESENT" && c.score !== null) comps[c.name] = String(c.score);
  }
  let status = r.status;
  if (defs.length > 0 && (status === "PRESENT" || status === "MISSING")) {
    status = Object.values(comps).some(filled) ? "PRESENT" : "MISSING";
  }
  const level = levels && status === "PRESENT" && r.score !== null ? levelOf(Number(r.score), max, levels) : "";
  return {
    studentId: r.studentId,
    admissionNumber: r.admissionNumber,
    name: r.name,
    stream: r.stream,
    score,
    status,
    comps,
    origScore: score,
    origStatus: status,
    origComps: { ...comps },
    levelMode: levels !== null,
    level,
    origLevel: level,
  };
}

/** The status that will be saved. For paper subjects, "present" only once every paper has a score. */
function entryStatus(r: EditRow, defs: ComponentDef[]): MarkStatus {
  if (defs.length === 0 || r.status === "ABSENT" || r.status === "EXEMPT") return r.status;
  return defs.every((d) => filled(r.comps[d.name] ?? "")) ? "PRESENT" : "MISSING";
}

function localError(r: EditRow, defs: ComponentDef[], max: number): string | null {
  if (r.status !== "PRESENT") return null;
  if (defs.length > 0) {
    for (const d of defs) {
      const v = r.comps[d.name] ?? "";
      if (!filled(v)) continue;
      const n = Number(v);
      if (!Number.isFinite(n)) return `${d.name}: not a number`;
      if (n < 0) return `${d.name}: cannot be negative`;
      if (n > d.max) return `${d.name}: above maximum of ${d.max}`;
    }
    return null;
  }
  if (r.levelMode) return r.level ? null : "Choose a level";
  if (r.score.trim() === "") return "Enter a score";
  const n = Number(r.score);
  if (!Number.isFinite(n)) return "Not a number";
  if (n < 0) return "Cannot be negative";
  if (n > max) return `Above maximum of ${max}`;
  return null;
}

function isDirty(r: EditRow, defs: ComponentDef[]): boolean {
  if (r.status !== r.origStatus) return true;
  if (r.levelMode) return r.status === "PRESENT" && r.level !== r.origLevel;
  if (defs.length > 0) return defs.some((d) => (r.comps[d.name] ?? "") !== (r.origComps[d.name] ?? ""));
  return r.status === "PRESENT" && r.score !== r.origScore;
}

/** Same arithmetic as the server: each paper's share, weighted, scaled to the subject maximum. */
function total(r: EditRow, defs: ComponentDef[], max: number): number | null {
  if (defs.length === 0 || r.status !== "PRESENT" || localError(r, defs, max)) return null;
  if (!defs.every((d) => filled(r.comps[d.name] ?? ""))) return null;
  const weight = defs.reduce((a, d) => a + d.weight, 0);
  const share = defs.reduce((a, d) => a + (d.weight * Number(r.comps[d.name])) / d.max, 0) / weight;
  return Math.round(share * max * 100) / 100;
}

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
    // An exam set for one class only lists that class's streams.
    const levels = (setup.data?.classLevels ?? []).filter((c) => !exam?.classLevel || c.id === exam.classLevel.id);
    const all = levels.flatMap((c) => c.streams.map((s) => ({ id: s.id, label: `${c.name} ${s.name}` })));
    if (!isTeacher) return all;
    const allowed = new Set(
      (mine.data?.assignments ?? []).filter((a) => a.subjectId === examSubject?.subjectId).map((a) => a.streamId),
    );
    return all.filter((s) => allowed.has(s.id));
  }, [setup.data, isTeacher, mine.data, examSubject, exam]);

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
  const defs = useMemo(() => sheet.data?.examSubject.components ?? [], [sheet.data]);
  const hasComps = defs.length > 0;
  const levels = useMemo(
    () => (sheet.data?.examSubject.entryMode === "LEVELS" && !hasComps ? (sheet.data.examSubject.levels ?? []) : null),
    [sheet.data, hasComps],
  );

  const [rows, setRows] = useState<EditRow[]>([]);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error" | "info"; text: string } | null>(null);
  const [importReport, setImportReport] = useState<{ applied: number; blank: number; issues: ImportIssue[] } | null>(null);

  useEffect(() => {
    setRows(sheet.data ? sheet.data.sheet.map((r) => toEdit(r, sheet.data!.examSubject.components, levels, sheet.data!.examSubject.maxMarks)) : []);
    setMessage(null);
    setImportReport(null);
  }, [sheet.data, levels]);

  const max = sheet.data?.examSubject.maxMarks ?? 100;
  const dirty = rows.filter((r) => isDirty(r, defs));
  const invalid = dirty.filter((r) => localError(r, defs, max));

  useEffect(() => {
    if (dirty.length === 0) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty.length]);

  const counts = useMemo(() => {
    const c = { PRESENT: 0, ABSENT: 0, EXEMPT: 0, MISSING: 0 };
    rows.forEach((r) => (c[entryStatus(r, defs)] += 1));
    return c;
  }, [rows, defs]);

  function patch(studentId: string, change: Partial<EditRow>) {
    setRows((rs) => rs.map((r) => (r.studentId === studentId ? { ...r, ...change, serverError: undefined } : r)));
  }

  function onScore(r: EditRow, value: string) {
    if (value.trim() === "") patch(r.studentId, { score: "", status: r.status === "PRESENT" ? "MISSING" : r.status });
    else patch(r.studentId, { score: value, status: "PRESENT" });
  }

  function onLevel(r: EditRow, level: string) {
    patch(r.studentId, { level, score: "", status: level ? "PRESENT" : "MISSING" });
  }

  function onComp(r: EditRow, name: string, value: string) {
    const comps = { ...r.comps, [name]: value };
    patch(r.studentId, { comps, status: Object.values(comps).some(filled) ? "PRESENT" : "MISSING" });
  }

  function onStatus(r: EditRow, status: MarkStatus) {
    const clear = status === "ABSENT" || status === "EXEMPT";
    patch(r.studentId, {
      status,
      score: status === "PRESENT" ? r.score : "",
      level: status === "PRESENT" ? r.level : "",
      comps: clear ? blankComps(defs) : r.comps,
    });
  }

  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    // Same column, next learner.
    const cell = e.currentTarget.closest("td");
    const tr = cell?.closest("tr");
    const col = cell && tr ? Array.from(tr.children).indexOf(cell) : -1;
    const next = tr?.nextElementSibling?.children[col]?.querySelector<HTMLInputElement>("input");
    next?.focus();
    next?.select();
  }

  async function save() {
    if (!examSubject) return;
    setSaving(true);
    setMessage(null);
    try {
      const entries = dirty.map((r) => {
        if (hasComps) {
          if (r.status === "ABSENT" || r.status === "EXEMPT") return { studentId: r.studentId, status: r.status };
          return {
            studentId: r.studentId,
            status: entryStatus(r, defs),
            components: defs.map((d) => ({
              name: d.name,
              score: filled(r.comps[d.name] ?? "") ? Number(r.comps[d.name]) : null,
              status: filled(r.comps[d.name] ?? "") ? "PRESENT" : "MISSING",
            })),
          };
        }
        if (r.levelMode) {
          return r.status === "PRESENT" ? { studentId: r.studentId, status: "PRESENT", level: r.level } : { studentId: r.studentId, status: r.status };
        }
        return { studentId: r.studentId, status: r.status, score: r.status === "PRESENT" ? Number(r.score) : null };
      });
      const res = await api<{ saved: number; rejected: { studentId: string; error: string }[] }>(`/marks/${examSubject.id}`, {
        method: "PUT",
        body: JSON.stringify({ entries }),
      });
      const rejected = new Map(res.rejected.map((r) => [r.studentId, r.error]));
      setRows((rs) =>
        rs.map((r) => {
          if (!isDirty(r, defs)) return r;
          const err = rejected.get(r.studentId);
          if (err) return { ...r, serverError: err };
          return { ...r, origScore: r.score, origStatus: r.status, origComps: { ...r.comps }, origLevel: r.level };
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
    const tooBig = uploadProblem(file.size);
    if (tooBig) {
      setMessage({ kind: "error", text: tooBig });
      return;
    }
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
      const tooMany = uploadProblem(0, table.length);
      if (tooMany) {
        setMessage({ kind: "error", text: tooMany });
        return;
      }
      const parsed = parseMarksTable(table, defs);
      if (parsed.fileError) {
        setMessage({ kind: "error", text: parsed.fileError });
        return;
      }
      const plan = planImport(
        rows.map((r) => ({ studentId: r.studentId, admissionNumber: r.admissionNumber, name: r.name, stream: r.stream, score: null, status: r.status })),
        parsed.entries,
        max,
        defs,
        levels?.map((l) => l.grade),
      );
      setRows((rs) =>
        rs.map((r) => {
          const u = plan.updates.get(r.studentId);
          if (!u) return r;
          const clear = u.status === "ABSENT" || u.status === "EXEMPT";
          return {
            ...r,
            status: u.status,
            score: u.score === null ? "" : String(u.score),
            level: !r.levelMode
              ? r.level
              : u.level
                ? u.level
                : levels && u.score !== null && u.status === "PRESENT"
                  ? levelOf(u.score, max, levels)
                  : "",
            comps: u.comps ? { ...blankComps(defs), ...u.comps } : clear ? blankComps(defs) : r.comps,
            serverError: undefined,
          };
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
    const head = hasComps ? ["admission", "name", ...defs.map((d) => d.name)] : ["admission", "name", levels ? "level" : "score"];
    const body = rows.map((r) => [
      r.admissionNumber,
      r.name,
      ...(hasComps ? defs.map((d) => r.comps[d.name] ?? "") : [levels ? (r.status === "PRESENT" ? r.level : "") : r.status === "PRESENT" ? r.score : ""]),
    ]);
    downloadCsv(safeFilename(`marks ${exam?.name ?? ""} ${sheet.data.examSubject.subject}`) + ".csv", toCsv([head, ...body]));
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
                  {examLabel(e)} ({e.term.name} {e.term.academicYear.name})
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
              {sheet.data.examSubject.subject} · out of {max} · {counts.PRESENT} complete, {counts.ABSENT} absent, {counts.EXEMPT} exempt,{" "}
              {counts.MISSING} to do
              {hasComps && <> · {defs.map((d) => `${d.name} /${d.max}`).join(", ")}</>}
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

          {sheet.data.examSubject.elective && (
            <p className="muted small">This is an elective, so only learners enrolled in it are listed. Enrolment is managed under Setup, Subjects.</p>
          )}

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
            <Empty>No learners found for this class{sheet.data.examSubject.elective ? " who take this subject" : ""}.</Empty>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Adm no</th>
                    <th>Name</th>
                    {hasComps ? (
                      <>
                        {defs.map((d) => (
                          <th key={d.name} className="num">
                            {d.name} / {d.max}
                          </th>
                        ))}
                        <th className="num">Total / {max}</th>
                      </>
                    ) : levels ? (
                      <th>Level</th>
                    ) : (
                      <th className="num">Score / {max}</th>
                    )}
                    <th>Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const dirtyRow = isDirty(r, defs);
                    const err = r.serverError ?? (dirtyRow ? localError(r, defs, max) : null);
                    const locked = r.status === "ABSENT" || r.status === "EXEMPT";
                    const t = total(r, defs, max);
                    return (
                      <tr key={r.studentId} className={err ? "row-error" : dirtyRow ? "row-dirty" : ""}>
                        <td>{r.admissionNumber}</td>
                        <td>{r.name}</td>
                        {hasComps ? (
                          <>
                            {defs.map((d) => (
                              <td key={d.name} className="num">
                                <input
                                  className="score"
                                  inputMode="decimal"
                                  value={r.comps[d.name] ?? ""}
                                  disabled={locked}
                                  onChange={(e) => onComp(r, d.name, e.target.value)}
                                  onKeyDown={onKey}
                                  aria-label={`${d.name} for ${r.name}`}
                                />
                              </td>
                            ))}
                            <td className="num strong">{t === null ? "–" : t}</td>
                          </>
                        ) : levels ? (
                          <td>
                            <select value={r.level} disabled={locked} onChange={(e) => onLevel(r, e.target.value)} aria-label={`Level for ${r.name}`}>
                              <option value="">Choose a level</option>
                              {levels.map((l) => (
                                <option key={l.grade} value={l.grade}>
                                  {l.grade}
                                  {l.descriptor ? ` - ${l.descriptor}` : ""}
                                </option>
                              ))}
                            </select>
                          </td>
                        ) : (
                          <td className="num">
                            <input
                              className="score"
                              inputMode="decimal"
                              value={r.score}
                              disabled={locked}
                              onChange={(e) => onScore(r, e.target.value)}
                              onKeyDown={onKey}
                              aria-label={`Score for ${r.name}`}
                            />
                          </td>
                        )}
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
            {hasComps && " The total is worked out from the papers using their weightings once every paper has a score."}
          </p>
        </>
      )}
    </>
  );
}
