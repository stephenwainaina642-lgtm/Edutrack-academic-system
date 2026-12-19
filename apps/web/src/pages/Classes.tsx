import { useMemo, useState } from "react";
import { Empty, Field, Notice, Tabs } from "../components/ui";
import { api } from "../lib/api";
import { errorMessage, useSetup } from "../lib/hooks";
import { PHASE_LABEL } from "../lib/schoolTypes";
import type { LevelPhase } from "../lib/types";

type Tab = "assign" | "matrix" | "classes";
type Msg = { kind: "ok" | "error"; text: string };
const PHASES = Object.keys(PHASE_LABEL) as LevelPhase[];
const TEACHING_ROLES = ["TEACHER", "HOD", "DEPUTY_PRINCIPAL", "PRINCIPAL", "DIRECTOR_OF_STUDIES", "EXAM_OFFICER"];

export function Classes() {
  const setup = useSetup();
  const [tab, setTab] = useState<Tab>("assign");
  const [msg, setMsg] = useState<Msg | null>(null);

  const data = setup.data;
  const levels = useMemo(() => [...(data?.classLevels ?? [])].sort((a, b) => a.order - b.order), [data]);
  const teachers = (data?.staff ?? []).filter((s) => s.active && TEACHING_ROLES.includes(s.role));

  async function act(fn: () => Promise<string | void>) {
    setMsg(null);
    try {
      const text = await fn();
      if (text) setMsg({ kind: "ok", text });
      setup.reload();
    } catch (e) {
      setMsg({ kind: "error", text: errorMessage(e) });
    }
  }

  if (setup.loading && !data) return <p className="muted">Loading...</p>;
  if (setup.error) return <Notice>{setup.error}</Notice>;
  if (!data) return null;
  if (levels.length === 0) {
    return (
      <>
        <h2>Classes and teachers</h2>
        <Empty>No classes yet. Open School profile and apply the school-type defaults, or add classes under Setup.</Empty>
      </>
    );
  }

  return (
    <>
      <h2>Classes and teachers</h2>
      <p className="muted">Decide what each class learns, who teaches it, and who is the class teacher.</p>
      <Tabs
        value={tab}
        onChange={(t) => {
          setTab(t);
          setMsg(null);
        }}
        tabs={[
          { id: "assign", label: "Assign teachers" },
          { id: "matrix", label: "Who teaches what" },
          { id: "classes", label: "Classes and learning areas" },
        ]}
      />
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}

      {tab === "assign" && <AssignTab data={data} levels={levels} teachers={teachers} act={act} />}
      {tab === "matrix" && <MatrixTab data={data} levels={levels} act={act} />}
      {tab === "classes" && <ClassesTab data={data} levels={levels} teachers={teachers} act={act} />}
    </>
  );
}

type Setup = NonNullable<ReturnType<typeof useSetup>["data"]>;
interface TabProps {
  data: Setup;
  levels: Setup["classLevels"];
  act: (fn: () => Promise<string | void>) => Promise<void>;
}

function AssignTab({ data, levels, teachers, act }: TabProps & { teachers: Setup["staff"] }) {
  const [teacherId, setTeacherId] = useState("");
  const [subjectIds, setSubjectIds] = useState<Set<string>>(new Set());
  const [streamIds, setStreamIds] = useState<Set<string>>(new Set());
  const [replace, setReplace] = useState(false);
  const [busy, setBusy] = useState(false);

  const flip = (set: Set<string>, id: string, upd: (s: Set<string>) => void) => {
    const n = new Set(set);
    n.has(id) ? n.delete(id) : n.add(id);
    upd(n);
  };
  // Only learning areas that at least one chosen class offers are worth ticking.
  const chosenLevels = levels.filter((l) => l.streams.some((s) => streamIds.has(s.id)));
  const offered = (l: (typeof levels)[number]) => new Set((l.offered ?? []).map((o) => o.subjectId));
  const subjectsShown = data.subjects.filter(
    (s) => chosenLevels.length === 0 || chosenLevels.some((l) => (l.offered ?? []).length === 0 || offered(l).has(s.id)),
  );
  const allStreams = levels.flatMap((l) => l.streams.map((s) => s.id));
  const ready = teacherId && subjectIds.size > 0 && streamIds.size > 0;

  async function submit() {
    setBusy(true);
    await act(async () => {
      const r = await api<{ created: number; skippedNotOffered: number; skippedExisting: number }>("/setup/assignments/bulk", {
        method: "POST",
        body: JSON.stringify({ teacherId, subjectIds: [...subjectIds], streamIds: [...streamIds], replaceExisting: replace }),
      });
      const notes = [
        r.skippedExisting ? `${r.skippedExisting} already assigned` : "",
        r.skippedNotOffered ? `${r.skippedNotOffered} skipped because that class does not offer the learning area` : "",
      ].filter(Boolean);
      return `${r.created} assignment(s) added${notes.length ? ` (${notes.join(", ")})` : ""}.`;
    });
    setBusy(false);
  }

  return (
    <section className="panel">
      <h3>Assign a teacher to learning areas and classes</h3>
      <p className="muted small">
        A primary class teacher usually takes every learning area in one class. A subject teacher takes one learning area across several classes.
        Tick what applies and save once.
      </p>
      <Field label="Teacher">
        <select value={teacherId} onChange={(e) => setTeacherId(e.target.value)}>
          <option value="">Choose a teacher</option>
          {teachers.map((t) => (
            <option key={t.id} value={t.id}>
              {t.firstName} {t.lastName}
            </option>
          ))}
        </select>
      </Field>

      <strong>Classes</strong>
      <div className="chips">
        {levels.map((l) => (
          <span key={l.id} className="chips">
            {l.streams.map((s) => (
              <label key={s.id}>
                <input type="checkbox" checked={streamIds.has(s.id)} onChange={() => flip(streamIds, s.id, setStreamIds)} />
                {l.name} {s.name}
              </label>
            ))}
          </span>
        ))}
      </div>
      <div className="toolbar">
        <button className="ghost" onClick={() => setStreamIds(new Set(allStreams))}>
          Select all classes
        </button>
        <button className="ghost" onClick={() => setStreamIds(new Set())}>
          Clear
        </button>
      </div>

      <strong>Learning areas</strong>
      <div className="chips">
        {subjectsShown.map((s) => (
          <label key={s.id}>
            <input type="checkbox" checked={subjectIds.has(s.id)} onChange={() => flip(subjectIds, s.id, setSubjectIds)} />
            {s.name}
          </label>
        ))}
      </div>
      <div className="toolbar">
        <button className="ghost" onClick={() => setSubjectIds(new Set(subjectsShown.map((s) => s.id)))}>
          Select all learning areas
        </button>
        <button className="ghost" onClick={() => setSubjectIds(new Set())}>
          Clear
        </button>
      </div>

      <label className="chips">
        <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
        Replace whoever teaches these learning areas now
      </label>
      <div className="toolbar">
        <button onClick={submit} disabled={!ready || busy}>
          {busy ? "Saving..." : "Save assignments"}
        </button>
      </div>
    </section>
  );
}

function MatrixTab({ data, levels, act }: Omit<TabProps, "teachers">) {
  const [levelId, setLevelId] = useState(levels[0]?.id ?? "");
  const level = levels.find((l) => l.id === levelId) ?? levels[0];
  const offered = new Set((level?.offered ?? []).map((o) => o.subjectId));
  const subjects = data.subjects.filter((s) => (level?.offered ?? []).length === 0 || offered.has(s.id));

  const byKey = new Map<string, { id: string; name: string }[]>();
  for (const t of data.staff) {
    for (const a of t.assignments) byKey.set(`${a.subjectId}|${a.streamId}`, [...(byKey.get(`${a.subjectId}|${a.streamId}`) ?? []), { id: a.id, name: `${t.firstName} ${t.lastName}` }]);
  }

  return (
    <>
      <div className="toolbar">
        <Field label="Class">
          <select value={level?.id} onChange={(e) => setLevelId(e.target.value)}>
            {levels.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {!level || level.streams.length === 0 ? (
        <Empty>This class has no streams yet.</Empty>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Learning area</th>
                {level.streams.map((s) => (
                  <th key={s.id}>{s.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {subjects.map((sub) => (
                <tr key={sub.id}>
                  <td>{sub.name}</td>
                  {level.streams.map((st) => {
                    const here = byKey.get(`${sub.id}|${st.id}`) ?? [];
                    return (
                      <td key={st.id}>
                        {here.length === 0 && <span className="muted small">Not assigned</span>}
                        {here.map((h) => (
                          <span key={h.id} className="pill">
                            {h.name}
                            <button
                              title="Remove this assignment"
                              aria-label={`Remove ${h.name}`}
                              onClick={() => confirm(`Remove ${h.name} from ${sub.name}, ${level.name} ${st.name}?`) && act(async () => { await api(`/setup/assignments/${h.id}`, { method: "DELETE" }); return "Assignment removed."; })}
                            >
                              ×
                            </button>
                          </span>
                        ))}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function ClassesTab({ data, levels, teachers, act }: TabProps & { teachers: Setup["staff"] }) {
  const [open, setOpen] = useState<string | null>(null);
  const [draft, setDraft] = useState<Set<string>>(new Set());

  function edit(levelId: string) {
    const l = levels.find((x) => x.id === levelId);
    setOpen(levelId);
    setDraft(new Set((l?.offered ?? []).map((o) => o.subjectId)));
  }

  return (
    <>
      {levels.map((l) => (
        <section className="panel" key={l.id}>
          <div className="toolbar between" style={{ margin: 0 }}>
            <strong>{l.name}</strong>
            <select
              aria-label={`Stage for ${l.name}`}
              value={l.phase ?? ""}
              onChange={(e) => act(async () => { await api(`/setup/class-levels/${l.id}`, { method: "PATCH", body: JSON.stringify({ phase: e.target.value }) }); return `${l.name} moved to ${PHASE_LABEL[e.target.value as LevelPhase]}.`; })}
            >
              {PHASES.map((p) => (
                <option key={p} value={p}>
                  {PHASE_LABEL[p]}
                </option>
              ))}
            </select>
          </div>

          {l.streams.length === 0 && <p className="muted small">No streams yet. Add one under Setup.</p>}
          {l.streams.map((s) => (
            <div className="toolbar" key={s.id} style={{ margin: 0 }}>
              <span style={{ minWidth: 110 }}>
                {l.name} {s.name}
              </span>
              <select
                aria-label={`Class teacher for ${l.name} ${s.name}`}
                value={s.classTeacherId ?? ""}
                onChange={(e) =>
                  act(async () => {
                    await api(`/setup/streams/${s.id}/class-teacher`, { method: "PUT", body: JSON.stringify({ teacherId: e.target.value || null }) });
                    return "Class teacher saved.";
                  })
                }
              >
                <option value="">No class teacher</option>
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.firstName} {t.lastName}
                  </option>
                ))}
              </select>
            </div>
          ))}

          {open === l.id ? (
            <>
              <strong className="small">Learning areas this class offers</strong>
              <div className="chips">
                {data.subjects.map((s) => (
                  <label key={s.id}>
                    <input
                      type="checkbox"
                      checked={draft.has(s.id)}
                      onChange={() => {
                        const n = new Set(draft);
                        n.has(s.id) ? n.delete(s.id) : n.add(s.id);
                        setDraft(n);
                      }}
                    />
                    {s.name}
                  </label>
                ))}
              </div>
              <div className="toolbar">
                <button
                  onClick={() =>
                    act(async () => {
                      await api(`/setup/class-levels/${l.id}/subjects`, { method: "PUT", body: JSON.stringify({ subjectIds: [...draft] }) });
                      setOpen(null);
                      return `${l.name} now offers ${draft.size} learning area(s).`;
                    })
                  }
                >
                  Save learning areas
                </button>
                <button className="ghost" onClick={() => setOpen(null)}>
                  Cancel
                </button>
              </div>
            </>
          ) : (
            <div className="toolbar" style={{ margin: 0 }}>
              <span className="muted small">
                {(l.offered ?? []).length === 0 ? "No restriction: every learning area is allowed." : `${(l.offered ?? []).length} learning areas offered.`}
              </span>
              <button className="ghost" onClick={() => edit(l.id)}>
                Edit learning areas
              </button>
            </div>
          )}
        </section>
      ))}
    </>
  );
}
