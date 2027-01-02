import { useEffect, useState, type FormEvent } from "react";
import { Empty, Field, Notice, Tabs } from "../components/ui";
import { api } from "../lib/api";
import { errorMessage, useFetch, useSetup } from "../lib/hooks";
import type { Boundary, Curriculum, GradeScale, RankingPolicy, RoundingMode, SetupOverview } from "../lib/types";

type Msg = { kind: "ok" | "error"; text: string } | null;
interface SectionProps {
  s: SetupOverview;
  reload: () => void;
}

/** Runs an API call and turns the result into a message the section can show. */
function useAction(reload: () => void) {
  const [msg, setMsg] = useState<Msg>(null);
  const run = async (fn: () => Promise<unknown>, okText: string) => {
    setMsg(null);
    try {
      await fn();
      setMsg({ kind: "ok", text: okText });
      reload();
      return true;
    } catch (e) {
      setMsg({ kind: "error", text: errorMessage(e) });
      return false;
    }
  };
  return { msg, setMsg, run };
}

const post = (path: string, body: unknown) => api(path, { method: "POST", body: JSON.stringify(body) });

// ---- Classes and streams -----------------------------------------------------------------------

function Classes({ s, reload }: SectionProps) {
  const { msg, run } = useAction(reload);
  const [className, setClassName] = useState("");
  const [order, setOrder] = useState(1);
  const [classId, setClassId] = useState("");
  const [streamName, setStreamName] = useState("");

  const addClass = async (e: FormEvent) => {
    e.preventDefault();
    if (await run(() => post("/setup/class-levels", { name: className.trim(), order }), "Class added.")) {
      setClassName("");
      setOrder(order + 1);
    }
  };
  const addStream = async (e: FormEvent) => {
    e.preventDefault();
    if (await run(() => post("/setup/streams", { classLevelId: classId || s.classLevels[0]?.id, name: streamName.trim() }), "Stream added.")) {
      setStreamName("");
    }
  };

  return (
    <>
      <p className="muted">
        Classes are year groups such as "Form 1" (8-4-4) or "Grade 7" (CBC). Streams split a class, for example "East" and "West".
      </p>
      <div className="split">
        <form className="panel" onSubmit={addClass}>
          <strong>Add a class</strong>
          <Field label="Name">
            <input value={className} onChange={(e) => setClassName(e.target.value)} placeholder="Form 1" required />
          </Field>
          <Field label="Order (1 is the lowest year)">
            <input type="number" min={0} value={order} onChange={(e) => setOrder(Number(e.target.value))} />
          </Field>
          <button>Add class</button>
        </form>
        <form className="panel" onSubmit={addStream}>
          <strong>Add a stream</strong>
          <Field label="Class">
            <select value={classId || s.classLevels[0]?.id || ""} onChange={(e) => setClassId(e.target.value)} disabled={s.classLevels.length === 0}>
              {s.classLevels.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Stream name">
            <input value={streamName} onChange={(e) => setStreamName(e.target.value)} placeholder="East" required />
          </Field>
          <button disabled={s.classLevels.length === 0}>Add stream</button>
        </form>
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {s.classLevels.length === 0 ? (
        <Empty>No classes yet.</Empty>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Class</th>
                <th>Streams</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {s.classLevels.map((c) => (
                <tr key={c.id}>
                  <td>{c.name}</td>
                  <td>{c.streams.map((x) => x.name).join(", ") || "–"}</td>
                  <td>
                    <button
                      className="link danger"
                      onClick={() =>
                        window.confirm(`Delete ${c.name}? Its streams, teacher assignments, timetable slots, schemes of work and lesson plans are removed. This cannot be undone.`) &&
                        void run(() => api(`/setup/class-levels/${c.id}`, { method: "DELETE" }), `${c.name} deleted.`)
                      }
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
    </>
  );
}

// ---- Subject enrolment (electives) ----------------------------------------------------------------

interface EnrolmentData {
  subject: { id: string; name: string; compulsory: boolean };
  students: { studentId: string; admissionNumber: string; name: string; enrolled: boolean }[];
}

function EnrolmentPanel({ s, subjectId, onClose }: { s: SetupOverview; subjectId: string; onClose: () => void }) {
  const streams = s.classLevels.flatMap((c) => c.streams.map((x) => ({ id: x.id, label: `${c.name} ${x.name}` })));
  const [streamId, setStreamId] = useState(streams[0]?.id ?? "");
  const { data, error, loading } = useFetch<EnrolmentData>(streamId ? `/setup/subjects/${subjectId}/enrolment?streamId=${streamId}` : null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [msg, setMsg] = useState<Msg>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setChecked(new Set((data?.students ?? []).filter((x) => x.enrolled).map((x) => x.studentId)));
    setMsg(null);
  }, [data]);

  const toggle = (id: string) =>
    setChecked((c) => {
      const n = new Set(c);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  async function save() {
    setSaving(true);
    setMsg(null);
    try {
      const r = await api<{ enrolled: number; added: number; removed: number }>(`/setup/subjects/${subjectId}/enrolment`, {
        method: "PUT",
        body: JSON.stringify({ streamId, studentIds: [...checked] }),
      });
      setMsg({ kind: "ok", text: `Saved. ${r.enrolled} learners take this subject (${r.added} added, ${r.removed} removed).` });
    } catch (e) {
      setMsg({ kind: "error", text: errorMessage(e) });
    } finally {
      setSaving(false);
    }
  }

  const students = data?.students ?? [];
  return (
    <section className="panel">
      <div className="toolbar between">
        <strong>Who takes {data?.subject.name ?? "this subject"}?</strong>
        <button className="link" onClick={onClose}>
          Close
        </button>
      </div>
      <Field label="Class">
        <select value={streamId} onChange={(e) => setStreamId(e.target.value)}>
          {streams.map((x) => (
            <option key={x.id} value={x.id}>
              {x.label}
            </option>
          ))}
        </select>
      </Field>
      {loading && <p className="muted small">Loading...</p>}
      {error && <Notice>{error}</Notice>}
      {students.length > 0 && (
        <>
          <div className="row">
            <button type="button" className="ghost" onClick={() => setChecked(new Set(students.map((x) => x.studentId)))}>
              Select all
            </button>
            <button type="button" className="ghost" onClick={() => setChecked(new Set())}>
              Select none
            </button>
            <span className="muted small">{checked.size} of {students.length} selected</span>
          </div>
          <div className="checks">
            {students.map((x) => (
              <label key={x.studentId} className="check">
                <input type="checkbox" checked={checked.has(x.studentId)} onChange={() => toggle(x.studentId)} />
                <span>
                  {x.name} <span className="muted small">({x.admissionNumber})</span>
                </span>
              </label>
            ))}
          </div>
          <button onClick={() => void save()} disabled={saving}>
            {saving ? "Saving..." : "Save enrolment"}
          </button>
        </>
      )}
      {data && students.length === 0 && <Empty>No learners in this class yet.</Empty>}
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
    </section>
  );
}

// ---- Subjects ------------------------------------------------------------------------------------

const SUBJECT_GROUPS = [
  { value: "COMPULSORY", label: "Compulsory (English, Kiswahili, Maths)" },
  { value: "SCIENCE", label: "Science" },
  { value: "HUMANITY", label: "Humanity" },
  { value: "APPLIED", label: "Applied and technical" },
  { value: "OTHER", label: "Other" },
];

function Subjects({ s, reload }: SectionProps) {
  const { msg, run } = useAction(reload);
  const [f, setF] = useState({ code: "", name: "", departmentId: "", compulsory: false, group: "OTHER" });
  const [dept, setDept] = useState("");
  const [enrolId, setEnrolId] = useState<string | null>(null);

  const setCompulsory = (id: string, compulsory: boolean) =>
    run(() => api(`/setup/subjects/${id}`, { method: "PATCH", body: JSON.stringify({ compulsory }) }), compulsory ? "Now compulsory: every learner takes it." : "Now an elective: choose who takes it.");

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (await run(() => post("/setup/subjects", { code: f.code.trim(), name: f.name.trim(), departmentId: f.departmentId || null, compulsory: f.compulsory, group: f.group }), "Subject added.")) {
      setF({ ...f, code: "", name: "" });
    }
  };
  const addDept = async (e: FormEvent) => {
    e.preventDefault();
    if (await run(() => post("/setup/departments", { name: dept.trim() }), "Department added.")) setDept("");
  };

  return (
    <>
      <div className="split">
        <form className="panel" onSubmit={add}>
          <strong>Add a subject</strong>
          <Field label="Code">
            <input value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} placeholder="121" required />
          </Field>
          <Field label="Name">
            <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Mathematics" required />
          </Field>
          <Field label="Department">
            <select value={f.departmentId} onChange={(e) => setF({ ...f, departmentId: e.target.value })}>
              <option value="">None</option>
              {s.departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Group (decides the KCSE best-seven mean)">
            <select value={f.group} onChange={(e) => setF({ ...f, group: e.target.value })}>
              {SUBJECT_GROUPS.map((g) => (
                <option key={g.value} value={g.value}>
                  {g.label}
                </option>
              ))}
            </select>
          </Field>
          <label className="check">
            <input type="checkbox" checked={f.compulsory} onChange={(e) => setF({ ...f, compulsory: e.target.checked })} />
            <span>Compulsory (every learner takes it)</span>
          </label>
          <button>Add subject</button>
        </form>
        <form className="panel" onSubmit={addDept}>
          <strong>Add a department</strong>
          <Field label="Name">
            <input value={dept} onChange={(e) => setDept(e.target.value)} placeholder="Sciences" required />
          </Field>
          <button>Add department</button>
        </form>
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {enrolId && <EnrolmentPanel s={s} subjectId={enrolId} onClose={() => setEnrolId(null)} />}
      {s.subjects.length === 0 ? (
        <Empty>No subjects yet.</Empty>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Code</th>
                <th>Subject</th>
                <th>Department</th>
                {s.school.curriculum === "KCSE_844" && <th>Group</th>}
                <th>Taken by</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {s.subjects.map((x) => (
                <tr key={x.id}>
                  <td>{x.code}</td>
                  <td>{x.name}</td>
                  <td>{x.department?.name ?? "–"}</td>
                  {s.school.curriculum === "KCSE_844" && (
                    <td>
                      <select
                        aria-label={`Group for ${x.name}`}
                        value={x.group ?? "OTHER"}
                        onChange={(e) => void run(() => api(`/setup/subjects/${x.id}`, { method: "PATCH", body: JSON.stringify({ group: e.target.value }) }), "Group updated.")}
                      >
                        {SUBJECT_GROUPS.map((g) => (
                          <option key={g.value} value={g.value}>
                            {g.label}
                          </option>
                        ))}
                      </select>
                    </td>
                  )}
                  <td>{x.compulsory ? "Everyone" : "Chosen learners (elective)"}</td>
                  <td>
                    {!x.compulsory && (
                      <button className="link" onClick={() => setEnrolId(x.id)}>
                        Who takes it
                      </button>
                    )}{" "}
                    <button className="link" onClick={() => void setCompulsory(x.id, !x.compulsory)}>
                      {x.compulsory ? "Make elective" : "Make compulsory"}
                    </button>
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

// ---- Staff and assignments ------------------------------------------------------------------------

const ROLES = [
  { value: "TEACHER", label: "Teacher" },
  { value: "HOD", label: "Head of department" },
  { value: "EXAM_OFFICER", label: "Exam officer" },
  { value: "REGISTRAR", label: "Registrar" },
  { value: "BURSAR", label: "Bursar" },
  { value: "DIRECTOR_OF_STUDIES", label: "Director of studies" },
  { value: "DEPUTY_PRINCIPAL", label: "Deputy principal" },
  { value: "PRINCIPAL", label: "Principal" },
  { value: "SCHOOL_ADMIN", label: "School admin" },
];

function Staff({ s, reload }: SectionProps) {
  const { msg, run } = useAction(reload);
  const [f, setF] = useState({ firstName: "", lastName: "", email: "", password: "", role: "TEACHER", departmentId: "" });
  const [a, setA] = useState({ teacherId: "", subjectId: "", streamId: "" });
  const [creds, setCreds] = useState<{ email: string; password: string } | null>(null);
  const streams = s.classLevels.flatMap((c) => c.streams.map((x) => ({ id: x.id, label: `${c.name} ${x.name}` })));
  const teachers = s.staff.filter((x) => x.active && (x.role === "TEACHER" || x.role === "HOD" || x.role === "EXAM_OFFICER"));

  const add = async (e: FormEvent) => {
    e.preventDefault();
    setCreds(null);
    try {
      const r = await api<{ temporaryPassword: string }>("/setup/teachers", {
        method: "POST",
        body: JSON.stringify({ ...f, email: f.email.trim(), departmentId: f.departmentId || null }),
      });
      setCreds({ email: f.email.trim(), password: r.temporaryPassword });
      setF({ ...f, firstName: "", lastName: "", email: "", password: "" });
      reload();
    } catch (err) {
      setCreds(null);
      await run(() => Promise.reject(err), "");
    }
  };
  const resetPassword = async (m: { id: string; email: string }) => {
    if (!window.confirm(`Reset the password for ${m.email}? Their current password stops working.`)) return;
    setCreds(null);
    try {
      const r = await api<{ email: string; temporaryPassword: string }>(`/setup/teachers/${m.id}/reset-password`, { method: "POST" });
      setCreds({ email: r.email, password: r.temporaryPassword });
    } catch (err) {
      await run(() => Promise.reject(err), "");
    }
  };
  const assign = async (e: FormEvent) => {
    e.preventDefault();
    await run(
      () => post("/setup/assignments", { teacherId: a.teacherId || teachers[0]?.id, subjectId: a.subjectId || s.subjects[0]?.id, streamId: a.streamId || streams[0]?.id }),
      "Assignment added.",
    );
  };

  return (
    <>
      {creds && (
        <Notice kind="ok">
          <strong>Sign-in details for {creds.email}</strong>
          <div className="credentials">Temporary password: {creds.password}</div>
          <p className="small">Shown only now. Send it privately. They will choose their own password at first sign-in.</p>
          <button className="ghost" onClick={() => setCreds(null)}>
            Done
          </button>
        </Notice>
      )}
      <div className="split">
        <form className="panel" onSubmit={add}>
          <strong>Add a staff account</strong>
          <Field label="First name">
            <input value={f.firstName} onChange={(e) => setF({ ...f, firstName: e.target.value })} required />
          </Field>
          <Field label="Last name">
            <input value={f.lastName} onChange={(e) => setF({ ...f, lastName: e.target.value })} required />
          </Field>
          <Field label="Email">
            <input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required />
          </Field>
          <Field label="Temporary password (leave blank to generate one)">
            <input type="text" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} minLength={8} autoComplete="off" />
          </Field>
          <Field label="Role">
            <select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>
              {ROLES.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Department (optional)">
            <select value={f.departmentId} onChange={(e) => setF({ ...f, departmentId: e.target.value })}>
              <option value="">None</option>
              {s.departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </Field>
          {f.role === "HOD" && !f.departmentId && (
            <p className="muted small">A head of department only sees their own department's subjects once a department is chosen. Until then they see every subject.</p>
          )}
          <button>Create account</button>
        </form>
        <form className="panel" onSubmit={assign}>
          <strong>Assign a teacher to a subject and class</strong>
          <Field label="Teacher">
            <select value={a.teacherId || teachers[0]?.id || ""} onChange={(e) => setA({ ...a, teacherId: e.target.value })}>
              {teachers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.firstName} {t.lastName}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Subject">
            <select value={a.subjectId || s.subjects[0]?.id || ""} onChange={(e) => setA({ ...a, subjectId: e.target.value })}>
              {s.subjects.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Class">
            <select value={a.streamId || streams[0]?.id || ""} onChange={(e) => setA({ ...a, streamId: e.target.value })}>
              {streams.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.label}
                </option>
              ))}
            </select>
          </Field>
          <button disabled={teachers.length === 0 || s.subjects.length === 0 || streams.length === 0}>Assign</button>
          <p className="muted small">Teachers can only enter marks for the subjects and classes assigned to them.</p>
        </form>
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Role</th>
              <th>Department</th>
              <th>Teaching</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {s.staff.map((m) => (
              <tr key={m.id} className={m.active ? "" : "inactive"}>
                <td>
                  {m.firstName} {m.lastName}
                  <div className="muted small">{m.email}</div>
                </td>
                <td>{ROLES.find((r) => r.value === m.role)?.label ?? m.role}</td>
                <td>
                  <select
                    aria-label={`Department for ${m.firstName} ${m.lastName}`}
                    value={m.departmentId ?? ""}
                    onChange={(e) =>
                      void run(() => api(`/setup/teachers/${m.id}`, { method: "PATCH", body: JSON.stringify({ departmentId: e.target.value || null }) }), "Department updated.")
                    }
                  >
                    <option value="">None</option>
                    {s.departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                  {m.role === "HOD" && !m.departmentId && <div className="muted small">Sees all subjects until set</div>}
                </td>
                <td>
                  {m.assignments.length === 0 ? (
                    "–"
                  ) : (
                    <ul className="plain">
                      {m.assignments.map((x) => (
                        <li key={x.id}>
                          {x.subject.name}, {x.stream.classLevel.name} {x.stream.name}{" "}
                          <button className="link danger" onClick={() => void run(() => api(`/setup/assignments/${x.id}`, { method: "DELETE" }), "Assignment removed.")}>
                            remove
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </td>
                <td>
                  <button
                    className="link"
                    onClick={() => void run(() => api(`/setup/teachers/${m.id}`, { method: "PATCH", body: JSON.stringify({ active: !m.active }) }), m.active ? "Account deactivated." : "Account reactivated.")}
                  >
                    {m.active ? "Deactivate" : "Reactivate"}
                  </button>{" "}
                  <button className="link" onClick={() => void resetPassword(m)}>
                    Reset password
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

// ---- Grading ---------------------------------------------------------------------------------------

const ROUNDING: { value: RoundingMode; label: string }[] = [
  { value: "HALF_UP", label: "Round half up (64.5 becomes 65)" },
  { value: "HALF_EVEN", label: "Round half to even (64.5 becomes 64)" },
  { value: "FLOOR", label: "Always round down" },
  { value: "CEIL", label: "Always round up" },
];
const RANKING: { value: RankingPolicy; label: string }[] = [
  { value: "COMPETITION", label: "Ties share a position, next is skipped (1, 2, 2, 4)" },
  { value: "DENSE", label: "Ties share a position, none skipped (1, 2, 2, 3)" },
  { value: "NONE", label: "No ranking (recommended for CBC)" },
];

function Grading({ s, reload }: SectionProps) {
  const { msg, setMsg, run } = useAction(reload);
  const [id, setId] = useState("");
  const scale: GradeScale | undefined = s.gradeScales.find((g) => g.id === id) ?? s.gradeScales[0];

  const [draft, setDraft] = useState<{ name: string; rounding: RoundingMode; decimals: number; rankingPolicy: RankingPolicy; boundaries: Boundary[] } | null>(null);
  useEffect(() => {
    setDraft(
      scale
        ? { name: scale.name, rounding: scale.rounding, decimals: scale.decimals, rankingPolicy: scale.rankingPolicy, boundaries: scale.boundaries.map((b) => ({ ...b })) }
        : null,
    );
  }, [scale]);

  const [create, setCreate] = useState({ name: "", curriculum: "KCSE_844" as Curriculum });

  const save = async () => {
    if (!scale || !draft) return;
    const res = await run(
      () =>
        api(`/setup/grade-scales/${scale.id}`, {
          method: "PUT",
          body: JSON.stringify({
            ...draft,
            boundaries: draft.boundaries.map((b) => ({ grade: b.grade, minPercent: Number(b.minPercent), points: b.points === null || (b.points as unknown) === "" ? null : Number(b.points), descriptor: b.descriptor || null })),
          }),
        }),
      "Grading scale saved. Results using it now follow the new boundaries.",
    );
    void res;
  };

  const addScale = async (e: FormEvent) => {
    e.preventDefault();
    const cbc = create.curriculum === "CBC_CBE";
    if (
      await run(
        () => post("/setup/grade-scales", { name: create.name.trim(), curriculum: create.curriculum, rounding: "HALF_UP", decimals: 0, rankingPolicy: cbc ? "NONE" : "COMPETITION" }),
        "Scale created from the standard boundaries. Adjust them below if your school differs.",
      )
    ) {
      setCreate({ ...create, name: "" });
    }
  };

  const setB = (i: number, change: Partial<Boundary>) =>
    setDraft((d) => (d ? { ...d, boundaries: d.boundaries.map((b, j) => (j === i ? { ...b, ...change } : b)) } : d));

  return (
    <>
      <form className="panel" onSubmit={addScale}>
        <strong>Create a grading scale</strong>
        <div className="grid-form">
          <Field label="Name">
            <input value={create.name} onChange={(e) => setCreate({ ...create, name: e.target.value })} placeholder="Form 3 and 4 KCSE" required />
          </Field>
          <Field label="Start from">
            <select value={create.curriculum} onChange={(e) => setCreate({ ...create, curriculum: e.target.value as Curriculum })}>
              <option value="KCSE_844">Standard KCSE 12-point (A to E)</option>
              <option value="CBC_CBE">Standard CBE levels (EE, ME, AE, BE)</option>
            </select>
          </Field>
          <div className="form-actions">
            <button>Create</button>
          </div>
        </div>
      </form>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}

      {!scale || !draft ? (
        <Empty>No grading scales yet.</Empty>
      ) : (
        <section className="panel">
          <div className="toolbar">
            <Field label="Scale">
              <select value={scale.id} onChange={(e) => { setId(e.target.value); setMsg(null); }}>
                {s.gradeScales.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Name">
              <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            </Field>
            <Field label="Rounding">
              <select value={draft.rounding} onChange={(e) => setDraft({ ...draft, rounding: e.target.value as RoundingMode })}>
                {ROUNDING.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Decimal places">
              <input type="number" min={0} max={3} value={draft.decimals} onChange={(e) => setDraft({ ...draft, decimals: Math.min(3, Math.max(0, Number(e.target.value) || 0)) })} />
            </Field>
            <Field label="Ranking">
              <select value={draft.rankingPolicy} onChange={(e) => setDraft({ ...draft, rankingPolicy: e.target.value as RankingPolicy })}>
                {RANKING.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Grade</th>
                  <th>From % (inclusive)</th>
                  <th>Points</th>
                  <th>Descriptor</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {[...draft.boundaries]
                  .map((b, i) => ({ b, i }))
                  .sort((x, y) => Number(y.b.minPercent) - Number(x.b.minPercent))
                  .map(({ b, i }) => (
                    <tr key={i}>
                      <td>
                        <input className="narrow" value={b.grade} onChange={(e) => setB(i, { grade: e.target.value })} />
                      </td>
                      <td>
                        <input className="narrow" type="number" min={0} max={100} value={b.minPercent} onChange={(e) => setB(i, { minPercent: e.target.value as unknown as number })} />
                      </td>
                      <td>
                        <input className="narrow" type="number" value={b.points ?? ""} onChange={(e) => setB(i, { points: e.target.value === "" ? null : Number(e.target.value) })} />
                      </td>
                      <td>
                        <input value={b.descriptor ?? ""} onChange={(e) => setB(i, { descriptor: e.target.value })} />
                      </td>
                      <td>
                        <button type="button" className="link danger" onClick={() => setDraft({ ...draft, boundaries: draft.boundaries.filter((_, j) => j !== i) })}>
                          remove
                        </button>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          <div className="row">
            <button type="button" className="ghost" onClick={() => setDraft({ ...draft, boundaries: [...draft.boundaries, { grade: "", minPercent: 0, points: null, descriptor: null }] })}>
              Add a grade
            </button>
            <button type="button" onClick={() => void save()}>
              Save scale
            </button>
          </div>
          <p className="muted small">
            One grade must start at 0% so every score gets a grade. Points drive the KCSE total; descriptors appear on CBC report cards. Changing a scale used by past exams changes how those results read, and the change is recorded in the audit log.
          </p>
        </section>
      )}
    </>
  );
}

// ---- Calendar --------------------------------------------------------------------------------------

function Calendar({ s, reload }: SectionProps) {
  const { msg, run } = useAction(reload);
  const year = new Date().getFullYear();
  const [f, setF] = useState({ name: String(year), startDate: `${year}-01-05`, endDate: `${year}-11-27`, current: true });
  const [terms, setTerms] = useState([
    { name: "Term 1", startDate: `${year}-01-05`, endDate: `${year}-04-04` },
    { name: "Term 2", startDate: `${year}-04-27`, endDate: `${year}-08-07` },
    { name: "Term 3", startDate: `${year}-08-24`, endDate: `${year}-11-27` },
  ]);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    await run(() => post("/setup/academic-years", { ...f, terms }), "Academic year added.");
  };

  return (
    <>
      <form className="panel" onSubmit={add}>
        <strong>Add an academic year</strong>
        <div className="grid-form">
          <Field label="Year">
            <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required />
          </Field>
          <Field label="Starts">
            <input type="date" value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} required />
          </Field>
          <Field label="Ends">
            <input type="date" value={f.endDate} onChange={(e) => setF({ ...f, endDate: e.target.value })} required />
          </Field>
        </div>
        {terms.map((t, i) => (
          <div className="grid-form" key={i}>
            <Field label="Term">
              <input value={t.name} onChange={(e) => setTerms(terms.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} required />
            </Field>
            <Field label="Starts">
              <input type="date" value={t.startDate} onChange={(e) => setTerms(terms.map((x, j) => (j === i ? { ...x, startDate: e.target.value } : x)))} required />
            </Field>
            <Field label="Ends">
              <input type="date" value={t.endDate} onChange={(e) => setTerms(terms.map((x, j) => (j === i ? { ...x, endDate: e.target.value } : x)))} required />
            </Field>
          </div>
        ))}
        <label className="check">
          <input type="checkbox" checked={f.current} onChange={(e) => setF({ ...f, current: e.target.checked })} />
          <span>This is the current year</span>
        </label>
        <p className="muted small">Term dates shown are examples. Change them to match your school calendar.</p>
        <button>Add year</button>
      </form>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {s.academicYears.length === 0 ? (
        <Empty>No academic years yet.</Empty>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Year</th>
                <th>Terms</th>
              </tr>
            </thead>
            <tbody>
              {s.academicYears.map((y) => (
                <tr key={y.id}>
                  <td>
                    {y.name} {y.current && <span className="pill s-open">Current</span>}
                  </td>
                  <td>{y.terms.map((t) => t.name).join(", ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

// ---- Page --------------------------------------------------------------------------------------------

type Tab = "classes" | "subjects" | "staff" | "grading" | "calendar";

export function Setup() {
  const { data, error, loading, reload } = useSetup();
  const [tab, setTab] = useState<Tab>("classes");
  if (loading && !data) return <p className="muted">Loading...</p>;
  if (error) return <Notice>{error}</Notice>;
  if (!data) return null;
  const props = { s: data, reload: () => void reload() };
  return (
    <>
      <h2>Setup</h2>
      <p className="muted">{data.school.name}</p>
      <Tabs
        tabs={[
          { id: "classes", label: "Classes & streams" },
          { id: "subjects", label: "Subjects" },
          { id: "staff", label: "Staff & teaching" },
          { id: "grading", label: "Grading" },
          { id: "calendar", label: "Calendar" },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === "classes" && <Classes {...props} />}
      {tab === "subjects" && <Subjects {...props} />}
      {tab === "staff" && <Staff {...props} />}
      {tab === "grading" && <Grading {...props} />}
      {tab === "calendar" && <Calendar {...props} />}
    </>
  );
}
