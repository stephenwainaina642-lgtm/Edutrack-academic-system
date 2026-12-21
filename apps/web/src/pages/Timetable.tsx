import { useEffect, useMemo, useState } from "react";
import { Empty, Field, Notice, Tabs, plural } from "../components/ui";
import { useAuth } from "../lib/auth";
import { api } from "../lib/api";
import { errorMessage, useFetch, useSetup } from "../lib/hooks";
import { ACADEMIC_OFFICE, allowed } from "../lib/permissions";
import type { TimetableEntry, TimetableGenerateResult, TimetableOption, TimetablePeriod } from "../lib/types";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
type Tab = "class" | "teacher" | "day";

const fullName = (t: { firstName: string; lastName: string }) => `${t.firstName} ${t.lastName}`;

export function Timetable() {
  const { user } = useAuth();
  const canManage = allowed(user?.role, ACADEMIC_OFFICE);
  const isTeacher = user?.role === "TEACHER";
  const [tab, setTab] = useState<Tab>(isTeacher ? "teacher" : "class");
  const periods = useFetch<{ periods: TimetablePeriod[] }>("/timetable/periods");
  const list = periods.data?.periods ?? [];

  const tabs: { id: Tab; label: string }[] = [
    { id: "class", label: "By class" },
    { id: "teacher", label: isTeacher ? "My timetable" : "By teacher" },
    ...(canManage ? [{ id: "day" as Tab, label: "School day" }] : []),
  ];

  return (
    <>
      <h2>Timetable</h2>
      <p className="muted">Who teaches what, to which class and when. A class or a teacher cannot be placed in two lessons at once.</p>
      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      {periods.error && <Notice>{periods.error}</Notice>}
      {periods.loading && <p className="muted">Loading...</p>}
      {!periods.loading && list.length === 0 && tab !== "day" && (
        <Empty>
          {canManage ? "No school day yet. Open the School day tab to add the standard lesson times." : "The timetable has not been set up yet."}
        </Empty>
      )}
      {!periods.loading && list.length > 0 && tab === "class" && !isTeacher && <ClassView periods={list} canManage={canManage} />}
      {!periods.loading && list.length > 0 && tab === "class" && isTeacher && <Empty>Open My timetable to see your own week.</Empty>}
      {!periods.loading && list.length > 0 && tab === "teacher" && <TeacherView periods={list} />}
      {tab === "day" && canManage && <SchoolDay periods={list} reload={periods.reload} />}
    </>
  );
}

// ---- Grid --------------------------------------------------------------------------------------

function Grid({
  periods,
  entries,
  cell,
}: {
  periods: TimetablePeriod[];
  entries: TimetableEntry[];
  cell: (periodId: string, day: number, entry: TimetableEntry | undefined) => React.ReactNode;
}) {
  const at = useMemo(() => {
    const m = new Map<string, TimetableEntry>();
    for (const e of entries) m.set(`${e.periodId}|${e.dayOfWeek}`, e);
    return m;
  }, [entries]);
  return (
    <div className="table-wrap">
      <table className="timetable">
        <thead>
          <tr>
            <th>Time</th>
            {DAYS.map((d) => (
              <th key={d}>{d}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {periods.map((p) =>
            p.isBreak ? (
              <tr key={p.id} className="break-row">
                <td>
                  {p.startTime} to {p.endTime}
                </td>
                <td colSpan={5}>{p.name}</td>
              </tr>
            ) : (
              <tr key={p.id}>
                <td>
                  <strong>{p.name}</strong>
                  <div className="muted small">
                    {p.startTime} to {p.endTime}
                  </div>
                </td>
                {DAYS.map((_, i) => (
                  <td key={i} className="tt-cell">
                    {cell(p.id, i + 1, at.get(`${p.id}|${i + 1}`))}
                  </td>
                ))}
              </tr>
            ),
          )}
        </tbody>
      </table>
    </div>
  );
}

// ---- By class ------------------------------------------------------------------------------------

function ClassView({ periods, canManage }: { periods: TimetablePeriod[]; canManage: boolean }) {
  const setup = useSetup();
  const streams = useMemo(
    () =>
      (setup.data?.classLevels ?? [])
        .slice()
        .sort((a, b) => a.order - b.order)
        .flatMap((l) => l.streams.map((s) => ({ id: s.id, label: `${l.name} ${s.name}` }))),
    [setup.data],
  );
  const [streamId, setStreamId] = useState("");
  useEffect(() => {
    if (!streamId && streams.length > 0) setStreamId(streams[0].id);
  }, [streams, streamId]);

  const data = useFetch<{ entries: TimetableEntry[] }>(streamId ? `/timetable/stream/${streamId}` : null);
  const options = useFetch<{ options: TimetableOption[] }>(canManage && streamId ? `/timetable/options?streamId=${streamId}` : null);
  const [editing, setEditing] = useState<{ periodId: string; day: number } | null>(null);
  const [pick, setPick] = useState("");
  const [room, setRoom] = useState("");
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => setEditing(null), [streamId]);

  async function place() {
    if (!editing || !pick) return;
    const [subjectId, teacherId] = pick.split("|");
    setBusy(true);
    setMsg(null);
    try {
      await api("/timetable/entries", {
        method: "PUT",
        body: JSON.stringify({ streamId, periodId: editing.periodId, dayOfWeek: editing.day, subjectId, teacherId, room: room || undefined }),
      });
      setEditing(null);
      data.reload();
    } catch (e) {
      setMsg({ kind: "error", text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }
  async function remove(id: string) {
    setBusy(true);
    try {
      await api(`/timetable/entries/${id}`, { method: "DELETE" });
      setEditing(null);
      data.reload();
    } catch (e) {
      setMsg({ kind: "error", text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  const opts = options.data?.options ?? [];
  const entries = data.data?.entries ?? [];

  return (
    <>
      <div className="toolbar between no-print">
        <Field label="Class">
          <select value={streamId} onChange={(e) => setStreamId(e.target.value)}>
            {streams.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </Field>
        <button className="ghost" onClick={() => window.print()}>
          Print
        </button>
      </div>
      {data.error && <Notice>{data.error}</Notice>}
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {canManage && streamId && opts.length === 0 && !options.loading && (
        <Notice kind="info">No teachers are assigned to this class yet. Assign them under Classes and teachers, then place lessons here.</Notice>
      )}
      <Grid
        periods={periods}
        entries={entries}
        cell={(periodId, day, entry) => {
          const isEditing = editing?.periodId === periodId && editing.day === day;
          if (isEditing) {
            return (
              <div className="tt-edit no-print">
                <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Subject and teacher">
                  <option value="">Choose lesson</option>
                  {opts.map((o) => (
                    <option key={`${o.subjectId}|${o.teacherId}`} value={`${o.subjectId}|${o.teacherId}`}>
                      {o.subject.name} ({fullName(o.teacher)})
                    </option>
                  ))}
                </select>
                <input placeholder="Room (optional)" value={room} onChange={(e) => setRoom(e.target.value)} maxLength={40} />
                <div className="row">
                  <button disabled={busy || !pick} onClick={place}>
                    Save
                  </button>
                  {entry && (
                    <button className="link danger" disabled={busy} onClick={() => remove(entry.id)}>
                      Clear
                    </button>
                  )}
                  <button className="link" onClick={() => setEditing(null)}>
                    Cancel
                  </button>
                </div>
              </div>
            );
          }
          const body = entry ? (
            <>
              <strong>{entry.subject.name}</strong>
              <div className="muted small">{fullName(entry.teacher)}</div>
              {entry.room && <div className="muted small">Room {entry.room}</div>}
            </>
          ) : canManage ? (
            <span className="muted small">Empty</span>
          ) : null;
          return canManage ? (
            <button
              className="tt-slot"
              onClick={() => {
                setEditing({ periodId, day });
                setPick(entry ? `${entry.subject.id}|${entry.teacher.id}` : "");
                setRoom(entry?.room ?? "");
                setMsg(null);
              }}
            >
              {body}
            </button>
          ) : (
            body
          );
        }}
      />
      {canManage && streamId && <Generate streams={streams} currentStream={streamId} onDone={data.reload} />}
    </>
  );
}

// ---- Fill automatically ---------------------------------------------------------------------------

function Generate({
  streams,
  currentStream,
  onDone,
}: {
  streams: { id: string; label: string }[];
  currentStream: string;
  onDone: () => void;
}) {
  const [scope, setScope] = useState<"this" | "all">("this");
  const [lessons, setLessons] = useState(4);
  const [preview, setPreview] = useState<TimetableGenerateResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const streamIds = scope === "this" ? [currentStream] : streams.map((s) => s.id);
  const body = (apply: boolean) => JSON.stringify({ streamIds, defaultLessons: lessons, apply });

  useEffect(() => setPreview(null), [scope, lessons, currentStream]);

  async function run(apply: boolean) {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<TimetableGenerateResult>("/timetable/generate", { method: "POST", body: body(apply) });
      if (apply) {
        setMsg({ kind: "ok", text: `Placed ${plural(r.placed, "lesson")}.` });
        setPreview(null);
        onDone();
      } else setPreview(r);
    } catch (e) {
      setMsg({ kind: "error", text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  async function clear() {
    if (!window.confirm(`Remove every lesson for ${scope === "this" ? "this class" : "all classes"}? This cannot be undone.`)) return;
    setBusy(true);
    try {
      const r = await api<{ removed: number }>("/timetable/clear", { method: "POST", body: JSON.stringify({ streamIds }) });
      setMsg({ kind: "ok", text: `Removed ${plural(r.removed, "lesson")}.` });
      setPreview(null);
      onDone();
    } catch (e) {
      setMsg({ kind: "error", text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel no-print" style={{ marginTop: 18 }}>
      <h3>Fill the timetable automatically</h3>
      <p className="muted">
        Uses the teachers assigned under Classes and teachers. Lessons already on the timetable stay where they are, and no teacher or class is double booked.
      </p>
      <div className="toolbar">
        <Field label="For">
          <select value={scope} onChange={(e) => setScope(e.target.value as "this" | "all")}>
            <option value="this">This class only</option>
            <option value="all">All classes</option>
          </select>
        </Field>
        <Field label="Lessons per subject each week">
          <input type="number" min={0} max={12} value={lessons} onChange={(e) => setLessons(Math.max(0, Math.min(12, Number(e.target.value) || 0)))} />
        </Field>
        <button className="ghost" disabled={busy} onClick={() => run(false)}>
          Preview
        </button>
        <button className="link danger" disabled={busy} onClick={clear}>
          Clear lessons
        </button>
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {preview && (
        <>
          <p>
            <strong>{plural(preview.placed, "lesson")}</strong> can be placed.
            {preview.unplaced.length > 0 && ` ${plural(preview.unplaced.reduce((n, u) => n + u.missing, 0), "lesson")} cannot fit.`}
          </p>
          {preview.unplaced.length > 0 && (
            <ul className="attention">
              {preview.unplaced.map((u, i) => (
                <li key={i}>
                  {u.cls} {u.subject}: {plural(u.missing, "lesson")} short. {u.teacher} has no free slot left for it.
                </li>
              ))}
            </ul>
          )}
          <div className="row">
            <button disabled={busy || preview.placed === 0} onClick={() => run(true)}>
              Place {plural(preview.placed, "lesson")}
            </button>
          </div>
        </>
      )}
    </section>
  );
}

// ---- By teacher ----------------------------------------------------------------------------------

function TeacherView({ periods }: { periods: TimetablePeriod[] }) {
  const { user } = useAuth();
  const isTeacher = user?.role === "TEACHER";
  const setup = useSetup();
  const teachers = useMemo(
    () => (setup.data?.staff ?? []).filter((s) => s.active && s.assignments.length > 0).sort((a, b) => fullName(a).localeCompare(fullName(b))),
    [setup.data],
  );
  const [teacherId, setTeacherId] = useState(isTeacher ? user!.id : "");
  useEffect(() => {
    if (!teacherId && teachers.length > 0) setTeacherId(teachers[0].id);
  }, [teachers, teacherId]);

  const data = useFetch<{ entries: TimetableEntry[] }>(teacherId ? `/timetable/teacher/${teacherId}` : null);
  const entries = data.data?.entries ?? [];
  const lessons = entries.length;

  return (
    <>
      <div className="toolbar between no-print">
        {!isTeacher ? (
          <Field label="Teacher">
            <select value={teacherId} onChange={(e) => setTeacherId(e.target.value)}>
              {teachers.map((t) => (
                <option key={t.id} value={t.id}>
                  {fullName(t)}
                </option>
              ))}
            </select>
          </Field>
        ) : (
          <span />
        )}
        <button className="ghost" onClick={() => window.print()}>
          Print
        </button>
      </div>
      {!isTeacher && teachers.length === 0 && !setup.loading && <Empty>No teachers have classes assigned yet.</Empty>}
      {data.error && <Notice>{data.error}</Notice>}
      {teacherId && (
        <>
          <p className="muted">{lessons === 0 ? "No lessons placed yet." : `${plural(lessons, "lesson")} a week.`}</p>
          <Grid
            periods={periods}
            entries={entries}
            cell={(_p, _d, e) =>
              e ? (
                <>
                  <strong>{e.subject.name}</strong>
                  <div className="muted small">
                    {e.stream.classLevel.name} {e.stream.name}
                  </div>
                  {e.room && <div className="muted small">Room {e.room}</div>}
                </>
              ) : null
            }
          />
        </>
      )}
    </>
  );
}

// ---- School day ----------------------------------------------------------------------------------

function SchoolDay({ periods, reload }: { periods: TimetablePeriod[]; reload: () => void }) {
  const [draft, setDraft] = useState({ name: "", startTime: "", endTime: "", isBreak: false });
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<unknown>, ok?: string) {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      if (ok) setMsg({ kind: "ok", text: ok });
      reload();
    } catch (e) {
      setMsg({ kind: "error", text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {periods.length === 0 ? (
        <section className="panel">
          <h3>Set up the school day</h3>
          <p className="muted">Start from the standard day: nine lessons of 40 minutes with a short break and lunch. You can change any time afterwards.</p>
          <button disabled={busy} onClick={() => run(() => api("/timetable/periods/defaults", { method: "POST" }), "School day added.")}>
            Use the standard school day
          </button>
        </section>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Period</th>
                <th>Starts</th>
                <th>Ends</th>
                <th>Type</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {periods.map((p) => (
                <tr key={p.id}>
                  <td>{p.name}</td>
                  <td>{p.startTime}</td>
                  <td>{p.endTime}</td>
                  <td>{p.isBreak ? "Break" : "Lesson"}</td>
                  <td>
                    <button
                      className="link danger"
                      disabled={busy}
                      onClick={() => window.confirm(`Delete ${p.name}?`) && run(() => api(`/timetable/periods/${p.id}`, { method: "DELETE" }))}
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <section className="panel" style={{ marginTop: 18 }}>
        <h3>Add a period</h3>
        <div className="toolbar">
          <Field label="Name">
            <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Lesson 10" maxLength={40} />
          </Field>
          <Field label="Starts">
            <input value={draft.startTime} onChange={(e) => setDraft({ ...draft, startTime: e.target.value })} placeholder="15:20" maxLength={5} />
          </Field>
          <Field label="Ends">
            <input value={draft.endTime} onChange={(e) => setDraft({ ...draft, endTime: e.target.value })} placeholder="16:00" maxLength={5} />
          </Field>
          <label className="check">
            <input type="checkbox" checked={draft.isBreak} onChange={(e) => setDraft({ ...draft, isBreak: e.target.checked })} /> Break or lunch
          </label>
          <button
            disabled={busy || !draft.name.trim() || !draft.startTime || !draft.endTime}
            onClick={() =>
              run(async () => {
                await api("/timetable/periods", { method: "POST", body: JSON.stringify(draft) });
                setDraft({ name: "", startTime: "", endTime: "", isBreak: false });
              })
            }
          >
            Add period
          </button>
        </div>
      </section>
    </>
  );
}
