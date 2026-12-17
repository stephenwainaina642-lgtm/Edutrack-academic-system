import { useState, type FormEvent } from "react";
import { Empty, Field, Notice } from "../components/ui";
import { api } from "../lib/api";
import { errorMessage, useExams, useFetch, useSetup } from "../lib/hooks";
import type { Exam, ExamStatus } from "../lib/types";

const ORDER: ExamStatus[] = ["DRAFT", "OPEN", "MARKING", "VALIDATED", "PUBLISHED", "CLOSED"];
const LABEL: Record<ExamStatus, string> = {
  DRAFT: "Draft",
  OPEN: "Open for entry",
  MARKING: "Marking",
  VALIDATED: "Validated",
  PUBLISHED: "Published",
  CLOSED: "Closed",
};
const HINT: Record<ExamStatus, string> = {
  DRAFT: "Not visible to teachers yet.",
  OPEN: "Teachers can enter marks.",
  MARKING: "Marking is under way; teachers can still enter marks.",
  VALIDATED: "Marks locked and checked. Nothing is missing.",
  PUBLISHED: "Results are final and report cards can be shared.",
  CLOSED: "Archived.",
};

interface Progress {
  progress: { subject: string; examSubjectId: string; total: number; PRESENT: number; ABSENT: number; EXEMPT: number; MISSING: number }[];
}

function ProgressView({ examId }: { examId: string }) {
  const { data, error, loading } = useFetch<Progress>(`/exams/${examId}/progress`);
  if (loading) return <p className="muted small">Loading progress...</p>;
  if (error) return <Notice>{error}</Notice>;
  if (!data || data.progress.every((p) => p.total === 0)) {
    return <p className="muted small">No entries yet. Progress appears once the exam is opened.</p>;
  }
  return (
    <div className="progress-list">
      {data.progress.map((p) => {
        const done = p.total - p.MISSING;
        const share = p.total ? (done / p.total) * 100 : 0;
        return (
          <div key={p.examSubjectId} className="progress-row">
            <span className="progress-name">{p.subject}</span>
            <div className="progress">
              <span style={{ width: `${share}%` }} />
            </div>
            <span className="muted small">
              {done}/{p.total} done{p.ABSENT ? ` · ${p.ABSENT} absent` : ""}
              {p.EXEMPT ? ` · ${p.EXEMPT} exempt` : ""}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function ExamCard({ exam, onChanged }: { exam: Exam; onChanged: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showProgress, setShowProgress] = useState(false);
  const idx = ORDER.indexOf(exam.status);
  const next = ORDER[idx + 1];
  const prev = ORDER[idx - 1];

  async function move(to: ExamStatus) {
    if (to === "PUBLISHED" && !window.confirm("Publish these results? Make sure they have been checked.")) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/exams/${exam.id}/status`, { method: "PATCH", body: JSON.stringify({ status: to }) });
      onChanged();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel">
      <div className="toolbar between">
        <div>
          <strong>{exam.name}</strong>
          <div className="muted small">
            {exam.term.name} {exam.term.academicYear.name} · {exam.gradeScale.name} · {exam.subjects.length} subjects
          </div>
        </div>
        <span className={`pill s-${exam.status.toLowerCase()}`}>{LABEL[exam.status]}</span>
      </div>
      <p className="muted small">{HINT[exam.status]}</p>
      {error && <Notice>{error}</Notice>}
      <div className="row">
        {prev && (
          <button className="ghost" disabled={busy} onClick={() => void move(prev)}>
            Back to {LABEL[prev].toLowerCase()}
          </button>
        )}
        {next && (
          <button disabled={busy} onClick={() => void move(next)}>
            Move to {LABEL[next].toLowerCase()}
          </button>
        )}
        {exam.status !== "DRAFT" && (
          <button className="ghost" onClick={() => setShowProgress((v) => !v)}>
            {showProgress ? "Hide progress" : "Show progress"}
          </button>
        )}
      </div>
      {showProgress && <ProgressView examId={exam.id} />}
    </section>
  );
}

export function Exams() {
  const exams = useExams();
  const setup = useSetup();

  const [name, setName] = useState("");
  const [termId, setTermId] = useState("");
  const [scaleId, setScaleId] = useState("");
  const [picked, setPicked] = useState<Record<string, string>>({}); // subjectId -> max marks text
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const s = setup.data;
  const terms = (s?.academicYears ?? []).flatMap((y) => y.terms.map((t) => ({ id: t.id, label: `${t.name} ${y.name}` })));

  function toggle(subjectId: string, on: boolean) {
    setPicked((p) => {
      const copy = { ...p };
      if (on) copy[subjectId] = "100";
      else delete copy[subjectId];
      return copy;
    });
  }

  async function create(e: FormEvent) {
    e.preventDefault();
    setMsg(null);
    const subjects = Object.entries(picked).map(([subjectId, max]) => ({ subjectId, maxMarks: Number(max) }));
    if (subjects.length === 0) return setMsg({ kind: "error", text: "Choose at least one subject." });
    if (subjects.some((x) => !(x.maxMarks > 0))) return setMsg({ kind: "error", text: "Maximum marks must be greater than 0." });
    try {
      await api("/exams", {
        method: "POST",
        body: JSON.stringify({ name: name.trim(), termId: termId || terms[0]?.id, gradeScaleId: scaleId || s?.gradeScales[0]?.id, subjects }),
      });
      setName("");
      setPicked({});
      setMsg({ kind: "ok", text: "Exam created as a draft. Move it to Open for entry when you are ready." });
      void exams.reload();
    } catch (err) {
      setMsg({ kind: "error", text: errorMessage(err) });
    }
  }

  return (
    <>
      <h2>Exams</h2>

      <details className="panel">
        <summary>Create an exam</summary>
        {s && (terms.length === 0 || s.gradeScales.length === 0 || s.subjects.length === 0) ? (
          <Notice kind="info">
            Before creating an exam, add {terms.length === 0 ? "an academic year with terms, " : ""}
            {s.gradeScales.length === 0 ? "a grading scale, " : ""}
            {s.subjects.length === 0 ? "subjects " : ""}under Setup.
          </Notice>
        ) : (
          <form onSubmit={create}>
            <div className="grid-form">
              <Field label="Exam name">
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. End of Term 1" required />
              </Field>
              <Field label="Term">
                <select value={termId || terms[0]?.id || ""} onChange={(e) => setTermId(e.target.value)}>
                  {terms.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Grading scale">
                <select value={scaleId || s?.gradeScales[0]?.id || ""} onChange={(e) => setScaleId(e.target.value)}>
                  {(s?.gradeScales ?? []).map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <p className="muted small">Subjects in this exam, and the maximum mark for each:</p>
            <div className="checks">
              {(s?.subjects ?? []).map((sub) => (
                <label key={sub.id} className="check">
                  <input type="checkbox" checked={sub.id in picked} onChange={(e) => toggle(sub.id, e.target.checked)} />
                  <span>{sub.name}</span>
                  {sub.id in picked && (
                    <input
                      className="max"
                      type="number"
                      min={1}
                      value={picked[sub.id]}
                      onChange={(e) => setPicked({ ...picked, [sub.id]: e.target.value })}
                      aria-label={`Maximum marks for ${sub.name}`}
                    />
                  )}
                </label>
              ))}
            </div>
            <div className="row">
              <button>Create exam</button>
              <button type="button" className="ghost" onClick={() => setPicked(Object.fromEntries((s?.subjects ?? []).map((x) => [x.id, "100"])))}>
                Select all
              </button>
            </div>
          </form>
        )}
        {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      </details>

      {exams.error && <Notice>{exams.error}</Notice>}
      {exams.data && exams.data.exams.length === 0 && <Empty>No exams yet.</Empty>}
      {exams.data?.exams.map((e) => (
        <ExamCard key={e.id} exam={e} onChanged={() => void exams.reload()} />
      ))}
      <p className="muted small">
        Opening an exam creates an empty entry for every active learner in every subject. For subjects a learner does not take (such as electives), the teacher marks them Exempt so they are not counted.
      </p>
    </>
  );
}
