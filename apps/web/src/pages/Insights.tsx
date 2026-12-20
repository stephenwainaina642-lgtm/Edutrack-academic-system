import { useEffect, useMemo, useState } from "react";
import { examLabel } from "../lib/examLabel";
import { Empty, Field, Notice, band, fmt } from "../components/ui";
import { useAuth } from "../lib/auth";
import { useExams, useFetch, useSetup } from "../lib/hooks";
import type { Assignment } from "../lib/types";

interface Trends {
  exams: { id: string; name: string; term: string; year: string; meanPercent: number | null; marksCounted: number }[];
  subjects: { subject: string; means: (number | null)[] }[];
}

interface Support {
  exam: { name: string };
  previousExam: { id: string; name: string } | null;
  threshold: number;
  declineBy: number;
  learners: {
    studentId: string;
    admissionNumber: string;
    name: string;
    stream: string;
    meanPercent: number;
    previousMean: number | null;
    change: number | null;
    weakSubjects: { subject: string; percent: number }[];
    reasons: string[];
  }[];
}

const REASON_LABEL: Record<string, string> = {
  LOW_MEAN: "Low mean",
  DECLINING: "Dropped since last exam",
  WEAK_SUBJECTS: "Several weak subjects",
};

export function Insights() {
  const { user } = useAuth();
  const isTeacher = user?.role === "TEACHER";
  const exams = useExams();
  const setup = useSetup();
  const mine = useFetch<{ assignments: Assignment[] }>(isTeacher ? "/setup/my-assignments" : null);

  const [streamId, setStreamId] = useState("");
  const [examId, setExamId] = useState("");
  const [threshold, setThreshold] = useState(40);

  const started = useMemo(
    () => (exams.data?.exams ?? []).filter((e) => e.status !== "DRAFT" && e.status !== "OPEN"),
    [exams.data],
  );
  useEffect(() => {
    if (!examId && started.length > 0) setExamId(started[0].id);
  }, [started, examId]);

  const streamOptions = useMemo(() => {
    const all = (setup.data?.classLevels ?? []).flatMap((c) => c.streams.map((s) => ({ id: s.id, label: `${c.name} ${s.name}` })));
    if (!isTeacher) return all;
    const allowed = new Set((mine.data?.assignments ?? []).map((a) => a.streamId));
    return all.filter((s) => allowed.has(s.id));
  }, [setup.data, isTeacher, mine.data]);

  const sq = streamId ? `streamId=${streamId}` : "";
  const trends = useFetch<Trends>(`/analytics/trends${sq ? `?${sq}` : ""}`);
  const support = useFetch<Support>(
    examId ? `/analytics/support?examId=${examId}&threshold=${threshold}${sq ? `&${sq}` : ""}` : null,
  );

  if (exams.loading || setup.loading) return <p className="muted">Loading...</p>;

  const t = trends.data;
  const maxMean = Math.max(100, ...(t?.exams.map((e) => e.meanPercent ?? 0) ?? [0]));

  return (
    <>
      <h2>Insights</h2>
      <div className="toolbar">
        <Field label="Class">
          <select value={streamId} onChange={(e) => setStreamId(e.target.value)}>
            <option value="">{isTeacher ? "All my classes" : "All classes"}</option>
            {streamOptions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <h3>Performance over time</h3>
      {trends.error && <Notice>{trends.error}</Notice>}
      {t && t.exams.length === 0 && <Empty>Trends appear once at least one exam has marks.</Empty>}
      {t && t.exams.length > 0 && (
        <>
          <div className="bars">
            {t.exams.map((e) => (
              <div className="bar-col" key={e.id} title={`${e.name}: ${e.meanPercent ?? "no marks"}%`}>
                <div className="bar-val">{e.meanPercent === null ? "–" : `${fmt(e.meanPercent)}%`}</div>
                <div className="bar-track">
                  <div className={`bar-fill ${band(e.meanPercent)}`} style={{ height: `${((e.meanPercent ?? 0) / maxMean) * 100}%` }} />
                </div>
                <div className="bar-label">
                  {e.name}
                  <br />
                  <span className="muted small">
                    {e.term} {e.year}
                  </span>
                </div>
              </div>
            ))}
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Subject mean %</th>
                  {t.exams.map((e) => (
                    <th key={e.id} className="num">
                      {e.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {t.subjects.map((s) => (
                  <tr key={s.subject}>
                    <td>{s.subject}</td>
                    {s.means.map((m, i) => (
                      <td key={i} className={`num ${band(m)}`}>
                        {fmt(m)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small">Averages use only scores that were actually entered. Absent, exempt and missing entries are left out.</p>
        </>
      )}

      <h3>Learners who may need support</h3>
      {started.length === 0 ? (
        <Empty>This list appears once marking has started for an exam.</Empty>
      ) : (
        <>
          <div className="toolbar">
            <Field label="Exam">
              <select value={examId} onChange={(e) => setExamId(e.target.value)}>
                {started.map((e) => (
                  <option key={e.id} value={e.id}>
                    {examLabel(e)} ({e.term.name} {e.term.academicYear.name})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Flag scores below (%)">
              <input type="number" min={1} max={100} value={threshold} onChange={(e) => setThreshold(Math.min(100, Math.max(1, Number(e.target.value) || 40)))} />
            </Field>
          </div>
          {support.error && <Notice>{support.error}</Notice>}
          {support.data && (
            <>
              <p className="muted">
                {support.data.learners.length} learner{support.data.learners.length === 1 ? "" : "s"} flagged
                {support.data.previousExam ? `, compared with ${support.data.previousExam.name}` : ""}. These are prompts for a teacher's judgement, not conclusions about a learner.
              </p>
              {support.data.learners.length > 0 && (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>Class</th>
                        <th className="num">Mean %</th>
                        <th className="num">Change</th>
                        <th>Subjects below {threshold}%</th>
                        <th>Why flagged</th>
                      </tr>
                    </thead>
                    <tbody>
                      {support.data.learners.map((l) => (
                        <tr key={l.studentId}>
                          <td>
                            {l.name} <span className="muted small">({l.admissionNumber})</span>
                          </td>
                          <td>{l.stream}</td>
                          <td className={`num strong ${band(l.meanPercent)}`}>{fmt(l.meanPercent)}</td>
                          <td className="num">{l.change === null ? "–" : `${l.change > 0 ? "+" : ""}${fmt(l.change)}`}</td>
                          <td>{l.weakSubjects.map((w) => `${w.subject} ${fmt(w.percent, 0)}`).join(", ") || "–"}</td>
                          <td>{l.reasons.map((r) => REASON_LABEL[r] ?? r).join(", ")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </>
      )}
    </>
  );
}
