import { useMemo, useState, type FormEvent } from "react";
import { Empty, Field, Notice, genderLabel } from "../components/ui";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { downloadCsv } from "../lib/download";
import { errorMessage, useFetch, useSetup } from "../lib/hooks";
import { parseCsv, toCsv, uploadProblem } from "../lib/marksImport";
import type { StudentListItem, StudentRecord } from "../lib/types";

const norm = (s: unknown) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

interface ImportRow {
  admissionNumber: string;
  firstName: string;
  lastName: string;
  gender: string;
  className: string;
  streamName: string;
  guardianName: string;
  guardianPhone: string;
  guardianEmail: string;
  upi: string;
  dateOfBirth: string;
  residence: string;
}

/** Reads a learner list from a table whose first row is a header. */
function parseStudents(table: unknown[][]): { rows: ImportRow[]; error?: string } {
  if (table.length < 2) return { rows: [], error: "The file has no data rows" };
  const h = table[0].map(norm);
  const col = (...names: string[]) => h.findIndex((x) => names.includes(x));
  const idx = {
    adm: col("admission", "admissionnumber", "admno", "adm"),
    first: col("firstname", "first"),
    last: col("lastname", "last", "surname"),
    gender: col("gender", "sex"),
    cls: col("class", "classlevel", "form", "grade"),
    stream: col("stream"),
    phone: col("guardianphone", "phone", "parentphone"),
    email: col("guardianemail", "email", "parentemail"),
    guardian: col("guardianname", "parentname", "guardian", "parent"),
    upi: col("upi", "uniquepersonalidentifier", "nemisupi"),
    dob: col("dateofbirth", "dob", "birthdate"),
    residence: col("residence", "dayboarding", "boarding"),
  };
  const missing = (
    [["admission", idx.adm], ["firstName", idx.first], ["lastName", idx.last], ["class", idx.cls], ["stream", idx.stream]] as const
  )
    .filter(([, i]) => i === -1)
    .map(([n]) => n);
  if (missing.length) return { rows: [], error: `Missing column(s): ${missing.join(", ")}` };
  const get = (r: unknown[], i: number) => (i === -1 ? "" : String(r[i] ?? "").trim());
  return {
    rows: table.slice(1).filter((r) => r.some((c) => String(c ?? "").trim() !== "")).map((r) => ({
      admissionNumber: get(r, idx.adm),
      firstName: get(r, idx.first),
      lastName: get(r, idx.last),
      gender: get(r, idx.gender),
      className: get(r, idx.cls),
      streamName: get(r, idx.stream),
      guardianPhone: get(r, idx.phone),
      guardianEmail: get(r, idx.email),
      guardianName: get(r, idx.guardian),
      upi: get(r, idx.upi),
      dateOfBirth: get(r, idx.dob),
      residence: get(r, idx.residence),
    })),
  };
}

export function Students() {
  const { user } = useAuth();
  const canDelete = user?.role === "SCHOOL_ADMIN" || user?.role === "PRINCIPAL" || user?.role === "SUPER_ADMIN";
  const setup = useSetup();
  const [filterStream, setFilterStream] = useState("");
  const [search, setSearch] = useState("");
  const list = useFetch<{ students: StudentListItem[] }>(`/students${filterStream ? `?streamId=${filterStream}` : ""}`);

  const streams = useMemo(
    () => (setup.data?.classLevels ?? []).flatMap((c) => c.streams.map((s) => ({ id: s.id, label: `${c.name} ${s.name}` }))),
    [setup.data],
  );

  const [form, setForm] = useState({ admissionNumber: "", firstName: "", lastName: "", gender: "", streamId: "", guardianName: "", guardianPhone: "", guardianEmail: "", upi: "", dateOfBirth: "", residence: "" });
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [importMsg, setImportMsg] = useState<{ created: number; skipped: { row: number; admissionNumber: string; reason: string }[] } | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  async function add(e: FormEvent) {
    e.preventDefault();
    setMsg(null);
    try {
      await api("/students", {
        method: "POST",
        body: JSON.stringify({
          admissionNumber: form.admissionNumber.trim(),
          firstName: form.firstName.trim(),
          lastName: form.lastName.trim(),
          streamId: form.streamId || streams[0]?.id,
          ...(form.gender ? { gender: form.gender } : {}),
          ...(form.guardianPhone ? { guardianPhone: form.guardianPhone.trim() } : {}),
          ...(form.guardianEmail ? { guardianEmail: form.guardianEmail.trim() } : {}),
          ...(form.guardianName ? { guardianName: form.guardianName.trim() } : {}),
          ...(form.upi ? { upi: form.upi.trim() } : {}),
          ...(form.dateOfBirth ? { dateOfBirth: form.dateOfBirth } : {}),
          ...(form.residence ? { residence: form.residence } : {}),
        }),
      });
      setForm({ ...form, admissionNumber: "", firstName: "", lastName: "", guardianName: "", guardianPhone: "", guardianEmail: "", upi: "", dateOfBirth: "" });
      setMsg({ kind: "ok", text: "Learner added." });
      void list.reload();
    } catch (err) {
      setMsg({ kind: "error", text: errorMessage(err) });
    }
  }

  const [recordBusy, setRecordBusy] = useState<string | null>(null);
  async function record(s: StudentListItem) {
    setRecordBusy(s.id);
    setMsg(null);
    try {
      const rec = await api<StudentRecord>(`/students/${s.id}/record`);
      if (rec.exams.length === 0) {
        setMsg({ kind: "error", text: `${s.firstName} ${s.lastName} has no published results yet.` });
        return;
      }
      const { downloadStudentRecord } = await import("../lib/pdf");
      downloadStudentRecord(rec);
    } catch (err) {
      setMsg({ kind: "error", text: errorMessage(err) });
    } finally {
      setRecordBusy(null);
    }
  }

  async function remove(s: StudentListItem) {
    if (!window.confirm(`Remove ${s.firstName} ${s.lastName} from the active list? Past results are kept.`)) return;
    try {
      await api(`/students/${s.id}`, { method: "DELETE" });
      void list.reload();
    } catch (err) {
      setMsg({ kind: "error", text: errorMessage(err) });
    }
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    setImportMsg(null);
    setImportError(null);
    const tooBig = uploadProblem(file.size);
    if (tooBig) return setImportError(tooBig);
    try {
      let table: unknown[][];
      if (/\.xlsx$/i.test(file.name)) {
        const { default: readXlsxFile } = await import("read-excel-file");
        table = await readXlsxFile(file);
      } else table = parseCsv(await file.text());
      const tooMany = uploadProblem(0, table.length);
      if (tooMany) return setImportError(tooMany);
      const parsed = parseStudents(table);
      if (parsed.error) return setImportError(parsed.error);
      const res = await api<{ created: number; skipped: { row: number; admissionNumber: string; reason: string }[] }>("/students/import", {
        method: "POST",
        body: JSON.stringify({ rows: parsed.rows }),
      });
      setImportMsg(res);
      void list.reload();
    } catch (err) {
      setImportError(errorMessage(err));
    }
  }

  const students = (list.data?.students ?? []).filter((s) => {
    const q = search.trim().toLowerCase();
    return !q || `${s.firstName} ${s.lastName} ${s.admissionNumber}`.toLowerCase().includes(q);
  });

  return (
    <>
      <h2>Learners</h2>
      {streams.length === 0 && !setup.loading && (
        <Notice kind="info">Create at least one class and stream under Setup before adding students.</Notice>
      )}

      <details className="panel" open>
        <summary>Add a learner</summary>
        <form className="grid-form" onSubmit={add}>
          <Field label="Admission no">
            <input value={form.admissionNumber} onChange={(e) => setForm({ ...form, admissionNumber: e.target.value })} required />
          </Field>
          <Field label="First name">
            <input value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} required />
          </Field>
          <Field label="Last name">
            <input value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} required />
          </Field>
          <Field label="Gender">
            <select value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })}>
              <option value="">–</option>
              <option value="M">Male</option>
              <option value="F">Female</option>
            </select>
          </Field>
          <Field label="Class">
            <select value={form.streamId || streams[0]?.id || ""} onChange={(e) => setForm({ ...form, streamId: e.target.value })} required>
              {streams.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Guardian name">
            <input value={form.guardianName} maxLength={120} onChange={(e) => setForm({ ...form, guardianName: e.target.value })} />
          </Field>
          <Field label="UPI (NEMIS number)">
            <input value={form.upi} maxLength={40} onChange={(e) => setForm({ ...form, upi: e.target.value })} />
          </Field>
          <Field label="Date of birth">
            <input type="date" value={form.dateOfBirth} onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })} />
          </Field>
          <Field label="Day or boarding">
            <select value={form.residence} onChange={(e) => setForm({ ...form, residence: e.target.value })}>
              <option value="">Not set</option>
              <option value="DAY">Day</option>
              <option value="BOARDING">Boarding</option>
            </select>
          </Field>
          <Field label="Guardian phone">
            <input value={form.guardianPhone} onChange={(e) => setForm({ ...form, guardianPhone: e.target.value })} />
          </Field>
          <Field label="Guardian email">
            <input type="email" value={form.guardianEmail} onChange={(e) => setForm({ ...form, guardianEmail: e.target.value })} />
          </Field>
          <div className="form-actions">
            <button disabled={streams.length === 0}>Add learner</button>
          </div>
        </form>
        {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      </details>

      <details className="panel">
        <summary>Import from Excel / CSV</summary>
        <p className="muted small">
          First row must be headers: <code>admission, firstName, lastName, gender, class, stream, guardianName, guardianPhone, guardianEmail, upi, dateOfBirth, residence</code>. The last
          four are optional; dates are written YYYY-MM-DD and residence is DAY or BOARDING. The class and stream
          names must already exist, for example class "Form 1" and stream "East".
        </p>
        <div className="row">
          <label className="button ghost">
            Choose file
            <input type="file" accept=".xlsx,.csv,.txt" hidden onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />
          </label>
          <button
            className="ghost"
            onClick={() =>
              downloadCsv("students-template.csv", toCsv([["admission", "firstName", "lastName", "gender", "class", "stream", "guardianName", "guardianPhone", "guardianEmail", "upi", "dateOfBirth", "residence"], ["1001", "Amina", "Hassan", "F", "Grade 4", "East", "Fatuma Hassan", "0700000000", "parent@example.com", "ABC123XYZ", "2016-05-14", "DAY"]]))
            }
          >
            Download template
          </button>
        </div>
        {importError && <Notice>{importError}</Notice>}
        {importMsg && (
          <Notice kind={importMsg.skipped.length ? "info" : "ok"}>
            Added {importMsg.created} students.
            {importMsg.skipped.length > 0 && (
              <>
                {" "}
                {importMsg.skipped.length} skipped:
                <ul className="plain">
                  {importMsg.skipped.slice(0, 15).map((s) => (
                    <li key={`${s.row}-${s.admissionNumber}`}>
                      Row {s.row} ({s.admissionNumber}): {s.reason}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Notice>
        )}
      </details>

      <div className="toolbar">
        <Field label="Class">
          <select value={filterStream} onChange={(e) => setFilterStream(e.target.value)}>
            <option value="">All classes</option>
            {streams.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Search">
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name or admission no" />
        </Field>
      </div>

      {list.error && <Notice>{list.error}</Notice>}
      {students.length === 0 ? (
        <Empty>No students to show.</Empty>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Adm no</th>
                <th>Name</th>
                <th>Class</th>
                <th>Gender</th>
                <th>UPI</th>
                <th>Guardian phone</th>
                <th>Guardian email</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {students.map((s) => (
                <tr key={s.id}>
                  <td>{s.admissionNumber}</td>
                  <td>
                    {s.firstName} {s.lastName}
                  </td>
                  <td>
                    {s.stream.classLevel.name} {s.stream.name}
                  </td>
                  <td>{genderLabel(s.gender)}</td>
                  <td>{s.upi ?? "–"}</td>
                  <td>{s.guardianPhone ?? "–"}</td>
                  <td>{s.guardianEmail ?? "–"}</td>
                  <td>
                    <button className="link" disabled={recordBusy !== null} onClick={() => void record(s)}>
                      {recordBusy === s.id ? "..." : "Academic record"}
                    </button>{" "}
                    {canDelete && (
                      <button className="link danger" onClick={() => void remove(s)}>
                        Remove
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted small">{students.length} shown.</p>
    </>
  );
}
