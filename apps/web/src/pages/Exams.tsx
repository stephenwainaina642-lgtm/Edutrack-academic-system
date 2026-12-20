import { useState, type FormEvent } from "react";
import { examLabel } from "../lib/examLabel";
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

interface Pick {
  max: string;
  comps: { name: string; max: string; weight: string }[]; // papers/CATs; empty = a single mark
}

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
          <strong>{examLabel(exam)}</strong>
          <div className="muted small">
            {exam.classLevel ? "" : "Whole school · "}{exam.term.name} {exam.term.academicYear.name} · {exam.gradeScale.name} · {exam.subjects.length} subjects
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
  const [picked, setPicked] = useState<Record<string, Pick>>({});
  const [levelIds, setLevelIds] = useState<Set<string>>(new Set());
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  // List filters: "" means all.
  const [fClass, setFClass] = useState("");
  const [fTerm, setFTerm] = useState("");
  const [fStatus, setFStatus] = useState("");

  const s = setup.data;
  const terms = (s?.academicYears ?? []).flatMap((y) => y.terms.map((t) => ({ id: t.id, label: `${t.name} ${y.name}` })));
  const levels = [...(s?.classLevels ?? [])].sort((a, b) => a.order - b.order);
  const chosenLevels = levels.filter((l) => levelIds.has(l.id));
  // With classes chosen, only learning areas that at least one of them offers can be picked.
  const subjectChoices = (s?.subjects ?? []).filter(
    (sub) => chosenLevels.length === 0 || chosenLevels.some((l) => (l.offered ?? []).length === 0 || (l.offered ?? []).some((o) => o.subjectId === sub.id)),
  );

  // Only classes and terms that actually have an exam are offered as filters.
  const allExams = exams.data?.exams ?? [];
  const classChoices = [...new Map(allExams.filter((e) => e.classLevel).map((e) => [e.classLevel!.id, e.classLevel!])).values()].sort((a, b) =>
    (levels.find((l) => l.id === a.id)?.order ?? 0) - (levels.find((l) => l.id === b.id)?.order ?? 0),
  );
  const termChoices = [...new Map(allExams.map((e) => [e.term.id, { id: e.term.id, label: `${e.term.name} ${e.term.academicYear.name}` }])).values()];
  const shown = allExams.filter(
    (e) =>
      (fClass === "" || (fClass === "school" ? !e.classLevel : e.classLevel?.id === fClass)) &&
      (fTerm === "" || e.term.id === fTerm) &&
      (fStatus === "" || e.status === fStatus),
  );

  function toggle(subjectId: string, on: boolean) {
    setPicked((p) => {
      const copy = { ...p };
      if (on) copy[subjectId] = { max: "100", comps: [] };
      else delete copy[subjectId];
      return copy;
    });
  }

  async function create(e: FormEvent) {
    e.preventDefault();
    setMsg(null);
    const entries = Object.entries(picked);
    if (entries.length === 0) return setMsg({ kind: "error", text: "Choose at least one subject." });
    for (const [, p] of entries) {
      if (!(Number(p.max) > 0)) return setMsg({ kind: "error", text: "Maximum marks must be greater than 0." });
      const names = p.comps.map((c) => c.name.trim());
      if (names.some((n) => !n) || new Set(names).size !== names.length) {
        return setMsg({ kind: "error", text: "Each paper or CAT needs its own name." });
      }
      if (p.comps.some((c) => !(Number(c.max) > 0) || !(Number(c.weight) > 0))) {
        return setMsg({ kind: "error", text: "Each paper or CAT needs a maximum and a weighting above 0." });
      }
    }
    const subjects = entries.map(([subjectId, p]) => ({
      subjectId,
      maxMarks: Number(p.max),
      ...(p.comps.length > 0
        ? { components: p.comps.map((c) => ({ name: c.name.trim(), max: Number(c.max), weight: Number(c.weight) })) }
        : {}),
    }));
    try {
      const r = await api<{ exams?: unknown[]; notes?: { level: string | null; left_out: string[] }[] }>("/exams", {
        method: "POST",
        body: JSON.stringify({
          name: name.trim(),
          termId: termId || terms[0]?.id,
          gradeScaleId: scaleId || s?.gradeScales[0]?.id,
          classLevelIds: [...levelIds],
          subjects,
        }),
      });
      const made = r.exams?.length ?? 1;
      const left = (r.notes ?? []).map((n) => `${n.level} does not offer ${n.left_out.join(", ")}`);
      setName("");
      setPicked({});
      setMsg({
        kind: "ok",
        text: `${made === 1 ? "Exam created" : `${made} exams created, one for each class`} as ${made === 1 ? "a draft" : "drafts"}. Move ${made === 1 ? "it" : "them"} to Open for entry when you are ready.${left.length ? ` Left out: ${left.join("; ")}.` : ""}`,
      });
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
            <p className="muted small">
              Set for: leave every class unticked for a school-wide exam, or tick the classes. Ticking several makes one exam per class with the same
              subjects and maximum marks. If a class needs different subjects or maximums, make its exam separately.
            </p>
            <div className="chips">
              {levels.map((l) => (
                <label key={l.id}>
                  <input
                    type="checkbox"
                    checked={levelIds.has(l.id)}
                    onChange={(e) => {
                      const n = new Set(levelIds);
                      e.target.checked ? n.add(l.id) : n.delete(l.id);
                      setLevelIds(n);
                    }}
                  />
                  {l.name}
                </label>
              ))}
            </div>
            <p className="muted small">Subjects in this exam, and the maximum mark for each:</p>
            <div className="subject-picks">
              {subjectChoices.map((sub) => {
                const p = picked[sub.id];
                const setP = (change: Partial<Pick>) => setPicked({ ...picked, [sub.id]: { ...p, ...change } });
                return (
                  <div key={sub.id} className="subject-pick">
                    <label className="check">
                      <input type="checkbox" checked={!!p} onChange={(e) => toggle(sub.id, e.target.checked)} />
                      <span>{sub.name}</span>
                      {p && (
                        <>
                          <span className="muted small">out of</span>
                          <input
                            className="max"
                            type="number"
                            min={1}
                            value={p.max}
                            onChange={(e) => setP({ max: e.target.value })}
                            aria-label={`Maximum marks for ${sub.name}`}
                          />
                        </>
                      )}
                    </label>
                    {p && (
                      <div className="comps">
                        {p.comps.map((c, i) => (
                          <div className="comp-row" key={i}>
                            <input
                              value={c.name}
                              placeholder="Paper 1"
                              aria-label="Paper or CAT name"
                              onChange={(e) => setP({ comps: p.comps.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })}
                            />
                            <span className="muted small">max</span>
                            <input
                              className="max"
                              type="number"
                              min={1}
                              value={c.max}
                              aria-label="Paper or CAT maximum"
                              onChange={(e) => setP({ comps: p.comps.map((x, j) => (j === i ? { ...x, max: e.target.value } : x)) })}
                            />
                            <span className="muted small">weight</span>
                            <input
                              className="max"
                              type="number"
                              min={1}
                              value={c.weight}
                              aria-label="Paper or CAT weighting"
                              onChange={(e) => setP({ comps: p.comps.map((x, j) => (j === i ? { ...x, weight: e.target.value } : x)) })}
                            />
                            <button type="button" className="link danger" onClick={() => setP({ comps: p.comps.filter((_, j) => j !== i) })}>
                              remove
                            </button>
                          </div>
                        ))}
                        <button
                          type="button"
                          className="link"
                          onClick={() => setP({ comps: [...p.comps, { name: p.comps.length === 0 ? "Paper 1" : "", max: p.comps.length === 0 ? p.max : "30", weight: "50" }] })}
                        >
                          {p.comps.length === 0 ? "+ Split into papers / CATs" : "+ Add another paper or CAT"}
                        </button>
                        {p.comps.length > 0 && (
                          <p className="muted small">
                            The subject mark is worked out from these, using each one's weighting (50 and 50 means half each) and scaled to {p.max}.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="row">
              <button>Create exam</button>
              <button type="button" className="ghost" onClick={() => setPicked(Object.fromEntries(subjectChoices.map((x) => [x.id, { max: "100", comps: [] }])))}>
                Select all
              </button>
            </div>
          </form>
        )}
        {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      </details>

      {exams.error && <Notice>{exams.error}</Notice>}
      {exams.data && exams.data.exams.length === 0 && <Empty>No exams yet.</Empty>}
      {exams.data && exams.data.exams.length > 1 && (
        <div className="filters">
          <Field label="Class">
            <select value={fClass} onChange={(e) => setFClass(e.target.value)}>
              <option value="">All classes</option>
              <option value="school">Whole school</option>
              {classChoices.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Term">
            <select value={fTerm} onChange={(e) => setFTerm(e.target.value)}>
              <option value="">All terms</option>
              {termChoices.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Status">
            <select value={fStatus} onChange={(e) => setFStatus(e.target.value)}>
              <option value="">Any status</option>
              {["DRAFT", "OPEN", "MARKING", "VALIDATED", "PUBLISHED", "CLOSED"].map((st) => (
                <option key={st} value={st}>
                  {st.charAt(0) + st.slice(1).toLowerCase()}
                </option>
              ))}
            </select>
          </Field>
          <span className="muted small">
            Showing {shown.length} of {exams.data.exams.length}
          </span>
        </div>
      )}
      {exams.data && exams.data.exams.length > 1 && shown.length === 0 && <Empty>No exam matches those filters.</Empty>}
      {shown.map((e) => (
        <ExamCard key={e.id} exam={e} onChanged={() => void exams.reload()} />
      ))}
      <p className="muted small">
        Opening an exam creates an empty entry for every active learner in every subject (only the learners of its class, for an exam set for one class). For subjects a learner does not take (such as electives), the teacher marks them Exempt so they are not counted.
      </p>
    </>
  );
}
