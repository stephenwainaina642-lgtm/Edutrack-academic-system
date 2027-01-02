import { useState, type ReactNode } from "react";
import { Empty, Field, Notice, Tabs, plural } from "../components/ui";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { errorMessage, useFetch } from "../lib/hooks";
import { LEADERSHIP, allowed } from "../lib/permissions";
import { downloadLesson, downloadScheme } from "../lib/pdfTeaching";
import { authorName, emptyContent, labelsForPhase, levelChoices, nextRow, prettyDate, subjectChoices } from "../lib/teaching";
import type { Lesson, LessonContent, LessonSummary, Scheme, SchemeRow, SchemeSummary, TeachingOptions } from "../lib/types";

type Tab = "lessons" | "schemes";
type View = { kind: "list" } | { kind: "scheme"; id: string | null } | { kind: "lesson"; id: string | null };

const put = (path: string, body: unknown) => api<never>(path, { method: "PUT", body: JSON.stringify(body) });
const post = (path: string, body: unknown) => api<never>(path, { method: "POST", body: JSON.stringify(body) });
const byWeek = (a: SchemeRow, b: SchemeRow) => a.week - b.week || a.lesson - b.lesson;

/** Schemes of work and lesson plans: a teacher's own, and for reviewers everyone's. */
export function Teaching() {
  const { data: opts, error, loading } = useFetch<TeachingOptions>("/teaching/options");
  const [tab, setTab] = useState<Tab>("lessons");
  const [view, setView] = useState<View>({ kind: "list" });
  const [flash, setFlash] = useState<string | null>(null);

  if (loading) return <p className="muted">Loading...</p>;
  if (error) return <Notice>{error}</Notice>;
  if (!opts) return <Empty>Lesson plans could not be loaded.</Empty>;

  const back = (message?: string) => {
    setView({ kind: "list" });
    if (message) setFlash(message);
  };
  const noClasses = opts.pairs !== null && opts.pairs.length === 0;

  return (
    <>
      <div className="page-head">
        <h2>Lesson plans</h2>
        {view.kind === "list" && !noClasses && (
          <button onClick={() => { setFlash(null); setView({ kind: tab === "lessons" ? "lesson" : "scheme", id: null }); }}>
            {tab === "lessons" ? "New lesson plan" : "New scheme of work"}
          </button>
        )}
      </div>
      {flash && <Notice kind="ok">{flash}</Notice>}
      {noClasses && (
        <Notice kind="info">
          No classes are assigned to you yet. Ask your school administrator to assign your classes and learning areas under Classes and teachers, then plan here.
        </Notice>
      )}

      {view.kind === "list" && (
        <>
          <Tabs<Tab>
            tabs={[{ id: "lessons", label: "Lesson plans" }, { id: "schemes", label: "Schemes of work" }]}
            value={tab}
            onChange={(t) => { setTab(t); setFlash(null); }}
          />
          {tab === "lessons" ? (
            <LessonList opts={opts} onOpen={(id) => setView({ kind: "lesson", id })} />
          ) : (
            <SchemeList opts={opts} onOpen={(id) => setView({ kind: "scheme", id })} />
          )}
        </>
      )}
      {view.kind === "scheme" && <SchemeEditor key={view.id ?? "new"} opts={opts} id={view.id} onBack={back} onOpen={(id) => setView({ kind: "scheme", id })} onLessons={() => { setTab("lessons"); }} />}
      {view.kind === "lesson" && <LessonEditor key={view.id ?? "new"} opts={opts} id={view.id} onBack={back} onOpen={(id) => setView({ kind: "lesson", id })} />}
    </>
  );
}

// ---- Shared pieces -----------------------------------------------------------------------------

function Filters({ opts, termId, setTermId }: { opts: TeachingOptions; termId: string; setTermId: (v: string) => void }) {
  return (
    <div className="toolbar">
      <Field label="Term">
        <select value={termId} onChange={(e) => setTermId(e.target.value)}>
          <option value="">All terms</option>
          {opts.terms.map((t) => (
            <option key={t.id} value={t.id}>{t.name} {t.year}</option>
          ))}
        </select>
      </Field>
    </div>
  );
}

const currentTerm = (o: TeachingOptions) => (o.terms.find((t) => t.current) ?? o.terms[0])?.id ?? "";
const query = (termId: string) => (termId ? `?termId=${encodeURIComponent(termId)}` : "");

function useDelete(reload: () => void, setError: (m: string | null) => void) {
  return async (path: string, what: string) => {
    if (!window.confirm(`Delete ${what}? This cannot be undone.`)) return;
    setError(null);
    try {
      await api(path, { method: "DELETE" });
      reload();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
}

function Selects({ opts, subjectId, classLevelId, termId, set, disabled }: {
  opts: TeachingOptions;
  subjectId: string;
  classLevelId: string;
  termId: string;
  set: (p: { subjectId?: string; classLevelId?: string; termId?: string }) => void;
  disabled: boolean;
}) {
  const subjects = subjectChoices(opts);
  const levels = levelChoices(opts, subjectId);
  return (
    <>
      <Field label="Learning area">
        <select
          value={subjectId}
          disabled={disabled}
          onChange={(e) => {
            const next = levelChoices(opts, e.target.value);
            set({ subjectId: e.target.value, classLevelId: next.some((l) => l.id === classLevelId) ? classLevelId : next[0]?.id ?? "" });
          }}
        >
          {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </Field>
      <Field label="Class">
        <select value={classLevelId} disabled={disabled} onChange={(e) => set({ classLevelId: e.target.value })}>
          {levels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
      </Field>
      <Field label="Term">
        <select value={termId} disabled={disabled} onChange={(e) => set({ termId: e.target.value })}>
          {opts.terms.map((t) => <option key={t.id} value={t.id}>{t.name} {t.year}</option>)}
        </select>
      </Field>
    </>
  );
}

const defaults = (o: TeachingOptions) => {
  const subjectId = subjectChoices(o)[0]?.id ?? "";
  return { subjectId, classLevelId: levelChoices(o, subjectId)[0]?.id ?? "", termId: currentTerm(o) };
};

// ---- Lists -------------------------------------------------------------------------------------

function SchemeList({ opts, onOpen }: { opts: TeachingOptions; onOpen: (id: string) => void }) {
  const [termId, setTermId] = useState(currentTerm(opts));
  const [err, setErr] = useState<string | null>(null);
  const { data, error, loading, reload } = useFetch<{ schemes: SchemeSummary[] }>(`/teaching/schemes${query(termId)}`);
  const del = useDelete(reload, setErr);
  return (
    <>
      <Filters opts={opts} termId={termId} setTermId={setTermId} />
      {(error || err) && <Notice>{error ?? err}</Notice>}
      {loading ? <p className="muted">Loading...</p> : !data || data.schemes.length === 0 ? (
        <Empty>No schemes of work yet. A scheme lays out the term, one line per lesson, and lesson plans can be made from it.</Empty>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Scheme</th><th>Class</th><th>Learning area</th><th>Term</th><th>Lines</th>{opts.readsAll && <th>Teacher</th>}<th /></tr>
            </thead>
            <tbody>
              {data.schemes.map((s) => (
                <tr key={s.id}>
                  <td className="strong">{s.title}</td>
                  <td>{s.classLevel.name}</td>
                  <td>{s.subject.name}</td>
                  <td>{s.term.name} {s.term.year}</td>
                  <td>{s.rowCount}</td>
                  {opts.readsAll && <td>{authorName(s.author)}</td>}
                  <td className="row">
                    <button className="ghost" onClick={() => onOpen(s.id)}>Open</button>
                    <button className="link" onClick={() => void del(`/teaching/schemes/${s.id}`, `"${s.title}"`)}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function LessonList({ opts, onOpen }: { opts: TeachingOptions; onOpen: (id: string) => void }) {
  const [termId, setTermId] = useState(currentTerm(opts));
  const [err, setErr] = useState<string | null>(null);
  const { data, error, loading, reload } = useFetch<{ lessons: LessonSummary[] }>(`/teaching/lessons${query(termId)}`);
  const del = useDelete(reload, setErr);
  return (
    <>
      <Filters opts={opts} termId={termId} setTermId={setTermId} />
      {(error || err) && <Notice>{error ?? err}</Notice>}
      {loading ? <p className="muted">Loading...</p> : !data || data.lessons.length === 0 ? (
        <Empty>No lesson plans yet. Start one with New lesson plan, or open a scheme of work and make lesson plans from its lines.</Empty>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Topic</th><th>Date</th><th>Class</th><th>Learning area</th><th>Status</th>{opts.readsAll && <th>Teacher</th>}<th /></tr>
            </thead>
            <tbody>
              {data.lessons.map((l) => (
                <tr key={l.id}>
                  <td className="strong">{l.topic}</td>
                  <td>{prettyDate(l.date) || "Not set"}</td>
                  <td>{l.classLevel.name}</td>
                  <td>{l.subject.name}</td>
                  <td><span className={l.status === "READY" ? "badge" : "badge-soft"}>{l.status === "READY" ? "Ready" : "Draft"}</span></td>
                  {opts.readsAll && <td>{authorName(l.author)}</td>}
                  <td className="row">
                    <button className="ghost" onClick={() => onOpen(l.id)}>Open</button>
                    <button className="link" onClick={() => void del(`/teaching/lessons/${l.id}`, `"${l.topic}"`)}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

// ---- Scheme of work editor ---------------------------------------------------------------------

function SchemeEditor(p: { opts: TeachingOptions; id: string | null; onBack: (m?: string) => void; onOpen: (id: string) => void; onLessons: () => void }) {
  const { data, error, loading } = useFetch<{ scheme: Scheme }>(p.id ? `/teaching/schemes/${p.id}` : null);
  if (p.id && loading) return <p className="muted">Loading...</p>;
  if (p.id && (error || !data)) return <><Notice>{error ?? "Scheme of work not found."}</Notice><button className="ghost" onClick={() => p.onBack()}>Back</button></>;
  return <SchemeForm {...p} initial={data?.scheme ?? null} />;
}

function SchemeForm({ opts, initial, onBack, onOpen, onLessons }: { opts: TeachingOptions; initial: Scheme | null; onBack: (m?: string) => void; onOpen: (id: string) => void; onLessons: () => void }) {
  const { user } = useAuth();
  const [head, setHead] = useState(() => initial ? { subjectId: initial.subject.id, classLevelId: initial.classLevel.id, termId: initial.term.id } : defaults(opts));
  const [title, setTitle] = useState(initial?.title ?? "");
  const [rows, setRows] = useState<SchemeRow[]>(initial?.rows ?? []);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const canEdit = !initial || initial.author.id === user?.id || allowed(user?.role, LEADERSHIP);
  const labels = labelsForPhase(opts.classLevels.find((l) => l.id === head.classLevelId)?.phase);
  const school = user?.school?.name ?? "";
  const touch = <T,>(fn: (v: T) => void) => (v: T) => { fn(v); setDirty(true); setMsg(null); };

  const setRow = (i: number, patch: Partial<SchemeRow>) => touch(() => setRows((r) => r.map((x, k) => (k === i ? { ...x, ...patch } : x))))(null);
  const addRow = () => touch(() => setRows((r) => [...r, nextRow(r)]))(null);
  const removeRow = (i: number) => touch(() => { setRows((r) => r.filter((_, k) => k !== i)); setPicked(new Set()); })(null);

  const save = async () => {
    setBusy(true);
    setMsg(null);
    const body = { ...head, title: title.trim(), rows: [...rows].sort(byWeek) };
    try {
      const r = initial
        ? await put(`/teaching/schemes/${initial.id}`, body)
        : await post("/teaching/schemes", body);
      const saved = (r as unknown as { scheme: Scheme }).scheme;
      setRows(saved.rows);
      setPicked(new Set());
      setDirty(false);
      if (!initial) onOpen(saved.id);
      else setMsg({ kind: "ok", text: "Saved." });
    } catch (e) {
      setMsg({ kind: "error", text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  const makeLessons = async () => {
    if (!initial || picked.size === 0) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = (await post("/teaching/lessons/from-scheme", { schemeId: initial.id, rows: [...picked] })) as unknown as { created: string[] };
      onLessons();
      onBack(`${plural(r.created.length, "lesson plan")} created from the scheme. Open each one to add the lesson steps.`);
    } catch (e) {
      setMsg({ kind: "error", text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  const ready = title.trim().length > 0 && head.subjectId && head.classLevelId && head.termId;

  return (
    <>
      <div className="toolbar between">
        <button className="ghost" onClick={() => onBack()}>Back to the list</button>
        {initial && <button className="ghost" onClick={() => downloadScheme({ ...initial, rows: [...rows].sort(byWeek) }, school, labels)}>Download PDF</button>}
      </div>
      {initial && !canEdit && <Notice kind="info">This scheme belongs to {authorName(initial.author)}. You can read it but not change it.</Notice>}
      <div className="panel">
        <div className="grid-form">
          <Selects opts={opts} {...head} disabled={!canEdit || !!initial} set={touch((p2) => setHead((h) => ({ ...h, ...p2 })))} />
          <Field label="Title">
            <input value={title} maxLength={200} disabled={!canEdit} onChange={(e) => touch(setTitle)(e.target.value)} placeholder="Term 1 scheme of work" />
          </Field>
        </div>
        {initial && <p className="muted small">The learning area, class and term are fixed once a scheme is saved. Start a new scheme to change them.</p>}
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              {initial && <th />}
              <th>Week</th><th>Lesson</th><th>{labels.strand}</th><th>{labels.subStrand}</th><th>{labels.outcomes}</th><th>{labels.inquiry}</th>
              <th>{labels.experiences}</th><th>Resources</th><th>Assessment</th><th>Remarks</th><th />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={12} className="muted">No lines yet. Add a line for each lesson in the term.</td></tr>}
            {rows.map((r, i) => (
              <tr key={i}>
                {initial && (
                  <td>
                    <input type="checkbox" aria-label={`Select week ${r.week} lesson ${r.lesson}`} checked={picked.has(i)} disabled={dirty}
                      onChange={(e) => setPicked((s) => { const n = new Set(s); if (e.target.checked) n.add(i); else n.delete(i); return n; })} />
                  </td>
                )}
                <td><input type="number" min={1} max={20} style={{ width: 64 }} value={r.week} disabled={!canEdit} onChange={(e) => setRow(i, { week: Number(e.target.value) || 1 })} /></td>
                <td><input type="number" min={1} max={10} style={{ width: 64 }} value={r.lesson} disabled={!canEdit} onChange={(e) => setRow(i, { lesson: Number(e.target.value) || 1 })} /></td>
                {(["strand", "subStrand", "outcomes", "inquiry", "experiences", "resources", "assessment", "remarks"] as const).map((f) => (
                  <td key={f}><textarea rows={3} value={r[f]} disabled={!canEdit} onChange={(e) => setRow(i, { [f]: e.target.value })} /></td>
                ))}
                <td>{canEdit && <button className="link" onClick={() => removeRow(i)}>Remove</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {canEdit && (
        <div className="toolbar">
          <button className="ghost" onClick={addRow} disabled={rows.length >= 120}>Add a line</button>
          <button onClick={() => void save()} disabled={busy || !ready}>{busy ? "Saving..." : "Save scheme"}</button>
          {initial && (
            <button className="ghost" onClick={() => void makeLessons()} disabled={busy || dirty || picked.size === 0}>
              {picked.size === 0 ? "Make lesson plans from selected lines" : `Make ${plural(picked.size, "lesson plan")}`}
            </button>
          )}
        </div>
      )}
      {initial && dirty && <p className="muted small">Save your changes before making lesson plans from the lines.</p>}
    </>
  );
}

// ---- Lesson plan editor ------------------------------------------------------------------------

function LessonEditor(p: { opts: TeachingOptions; id: string | null; onBack: (m?: string) => void; onOpen: (id: string) => void }) {
  const { data, error, loading } = useFetch<{ lesson: Lesson }>(p.id ? `/teaching/lessons/${p.id}` : null);
  if (p.id && loading) return <p className="muted">Loading...</p>;
  if (p.id && (error || !data)) return <><Notice>{error ?? "Lesson plan not found."}</Notice><button className="ghost" onClick={() => p.onBack()}>Back</button></>;
  return <LessonForm {...p} initial={data?.lesson ?? null} />;
}

function Area({ label, value, onChange, disabled, rows = 3 }: { label: string; value: string; onChange: (v: string) => void; disabled: boolean; rows?: number }): ReactNode {
  return (
    <Field label={label}>
      <textarea rows={rows} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );
}

function LessonForm({ opts, initial, onBack, onOpen }: { opts: TeachingOptions; initial: Lesson | null; onBack: (m?: string) => void; onOpen: (id: string) => void }) {
  const { user } = useAuth();
  const [head, setHead] = useState(() => initial ? { subjectId: initial.subject.id, classLevelId: initial.classLevel.id, termId: initial.term.id } : defaults(opts));
  const [topic, setTopic] = useState(initial?.topic ?? "");
  const [date, setDate] = useState(initial?.date ?? "");
  const [minutes, setMinutes] = useState(initial?.durationMinutes ?? 40);
  const [status, setStatus] = useState<"DRAFT" | "READY">(initial?.status ?? "DRAFT");
  const [c, setC] = useState<LessonContent>(initial?.content ?? emptyContent());
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const canEdit = !initial || initial.author.id === user?.id || allowed(user?.role, LEADERSHIP);
  const labels = labelsForPhase(opts.classLevels.find((l) => l.id === head.classLevelId)?.phase);
  const school = user?.school?.name ?? "";
  const field = (k: keyof LessonContent) => (v: string) => { setC((x) => ({ ...x, [k]: v })); setMsg(null); };

  const save = async () => {
    setBusy(true);
    setMsg(null);
    const unchanged = initial && initial.subject.id === head.subjectId && initial.classLevel.id === head.classLevelId && initial.term.id === head.termId;
    const body = { ...head, schemeId: unchanged ? initial.scheme?.id ?? null : null, date: date || null, topic: topic.trim(), durationMinutes: minutes, content: c, status };
    try {
      const r = (initial ? await put(`/teaching/lessons/${initial.id}`, body) : await post("/teaching/lessons", body)) as unknown as { lesson: Lesson };
      if (!initial) onOpen(r.lesson.id);
      else setMsg({ kind: "ok", text: "Saved." });
    } catch (e) {
      setMsg({ kind: "error", text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  const ready = topic.trim().length > 0 && head.subjectId && head.classLevelId && head.termId;
  const disabled = !canEdit;

  return (
    <>
      <div className="toolbar between">
        <button className="ghost" onClick={() => onBack()}>Back to the list</button>
        {initial && <button className="ghost" onClick={() => downloadLesson({ ...initial, topic, date: date || null, durationMinutes: minutes, status, content: c }, school, labels)}>Download PDF</button>}
      </div>
      {initial && !canEdit && <Notice kind="info">This lesson plan belongs to {authorName(initial.author)}. You can read it but not change it.</Notice>}
      {initial?.scheme && <p className="muted small">Made from the scheme "{initial.scheme.title}".</p>}
      <div className="panel">
        <div className="grid-form">
          <Selects opts={opts} {...head} disabled={disabled} set={(p2) => { setHead((h) => ({ ...h, ...p2 })); setMsg(null); }} />
          <Field label="Topic"><input value={topic} maxLength={200} disabled={disabled} onChange={(e) => { setTopic(e.target.value); setMsg(null); }} /></Field>
          <Field label="Date"><input type="date" value={date} disabled={disabled} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="Minutes"><input type="number" min={10} max={240} value={minutes} disabled={disabled} onChange={(e) => setMinutes(Math.min(240, Math.max(10, Number(e.target.value) || 40)))} /></Field>
          <Field label="Status">
            <select value={status} disabled={disabled} onChange={(e) => setStatus(e.target.value as "DRAFT" | "READY")}>
              <option value="DRAFT">Draft</option>
              <option value="READY">Ready to teach</option>
            </select>
          </Field>
        </div>
      </div>
      <div className="panel">
        <div className="grid-form">
          <Area label={labels.strand} value={c.strand} onChange={field("strand")} disabled={disabled} rows={2} />
          <Area label={labels.subStrand} value={c.subStrand} onChange={field("subStrand")} disabled={disabled} rows={2} />
        </div>
        <Area label={labels.outcomes} value={c.outcomes} onChange={field("outcomes")} disabled={disabled} />
        <Area label={labels.inquiry} value={c.inquiry} onChange={field("inquiry")} disabled={disabled} rows={2} />
        <div className="grid-form">
          <Area label={labels.competencies} value={c.competencies} onChange={field("competencies")} disabled={disabled} rows={2} />
          <Area label={labels.values} value={c.values} onChange={field("values")} disabled={disabled} rows={2} />
        </div>
        <Area label="Learning resources" value={c.resources} onChange={field("resources")} disabled={disabled} rows={2} />
      </div>
      <div className="panel">
        <Area label="Introduction" value={c.introduction} onChange={field("introduction")} disabled={disabled} />
        <Area label={labels.experiences} value={c.development} onChange={field("development")} disabled={disabled} rows={6} />
        <Area label="Conclusion" value={c.conclusion} onChange={field("conclusion")} disabled={disabled} />
        <Area label="Assessment" value={c.assessment} onChange={field("assessment")} disabled={disabled} />
        <Area label="Reflection after the lesson" value={c.reflection} onChange={field("reflection")} disabled={disabled} />
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {canEdit && (
        <div className="toolbar">
          <button onClick={() => void save()} disabled={busy || !ready}>{busy ? "Saving..." : "Save lesson plan"}</button>
        </div>
      )}
    </>
  );
}
