import { SCHOOL_TYPE_OPTIONS, schoolTypeLabel } from "../lib/schoolTypes";
import type { SchoolType } from "../lib/types";
import { useState, type FormEvent } from "react";
import { Empty, Field, Notice, Tile } from "../components/ui";
import { api } from "../lib/api";
import { errorMessage, useFetch } from "../lib/hooks";

interface PlatformSchool {
  id: string;
  name: string;
  code: string;
  county: string | null;
  curriculum: "KCSE_844" | "CBC_CBE";
  schoolType?: SchoolType;
  status: "ACTIVE" | "SUSPENDED";
  suspendedReason: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  createdAt: string;
  students: number;
  staff: number;
  exams: number;
  lastLoginAt: string | null;
}
interface Stats {
  activeSchools: number;
  suspendedSchools: number;
  students: number;
  staff: number;
  publishedExams: number;
}
interface AdminUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: string;
  active: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
}
interface Credentials {
  school?: string;
  code?: string;
  email: string;
  temporaryPassword: string;
}

const CURRICULA = [
  { value: "KCSE_844", label: "8-4-4 (Forms 1 to 4, KCSE)" },
  { value: "CBC_CBE", label: "CBC / CBE (Grades 7 to 9)" },
];

const date = (s: string | null) => (s ? new Date(s).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "Never");

/** Platform console for the people who run EduTrack: onboard schools, suspend or reactivate them, reset admin access. */
export function Platform() {
  const stats = useFetch<Stats>("/platform/stats");
  const schools = useFetch<{ schools: PlatformSchool[] }>("/platform/schools");
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [creds, setCreds] = useState<Credentials | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  function reload() {
    void stats.reload();
    void schools.reload();
  }

  async function setStatus(s: PlatformSchool, status: "ACTIVE" | "SUSPENDED") {
    let reason: string | undefined;
    if (status === "SUSPENDED") {
      const answer = window.prompt(`Suspend ${s.name}? Nobody at the school will be able to sign in.\n\nReason (optional):`, "");
      if (answer === null) return;
      reason = answer;
    }
    setMsg(null);
    try {
      await api(`/platform/schools/${s.id}`, { method: "PATCH", body: JSON.stringify({ status, suspendedReason: reason }) });
      setMsg({ kind: "ok", text: status === "SUSPENDED" ? `${s.name} suspended.` : `${s.name} reactivated.` });
      reload();
    } catch (e) {
      setMsg({ kind: "error", text: errorMessage(e) });
    }
  }

  return (
    <>
      <h2>Platform</h2>
      {stats.data && (
        <section className="tiles">
          <Tile value={stats.data.activeSchools} label="Active schools" />
          <Tile value={stats.data.suspendedSchools} label="Suspended" />
          <Tile value={stats.data.students} label="Learners" />
          <Tile value={stats.data.staff} label="Staff accounts" />
          <Tile value={stats.data.publishedExams} label="Published exams" />
        </section>
      )}
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {creds && <CredentialsCard creds={creds} onClose={() => setCreds(null)} />}

      <OnboardForm
        onCreated={(c) => {
          setCreds(c);
          reload();
        }}
      />

      <h3>Schools</h3>
      {schools.error && <Notice>{schools.error}</Notice>}
      {schools.data && schools.data.schools.length === 0 && <Empty>No schools yet. Onboard the first one above.</Empty>}
      {schools.data && schools.data.schools.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>School</th>
                <th>Code</th>
                <th>Curriculum</th>
                <th className="num">Learners</th>
                <th className="num">Staff</th>
                <th className="num">Exams</th>
                <th>Last sign-in</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {schools.data.schools.map((s) => (
                <SchoolRow
                  key={s.id}
                  s={s}
                  expanded={open === s.id}
                  onToggle={() => setOpen(open === s.id ? null : s.id)}
                  onStatus={(st) => void setStatus(s, st)}
                  onCreds={(c) => setCreds({ ...c, school: s.name })}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function CredentialsCard({ creds, onClose }: { creds: Credentials; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const text = `${creds.school ? creds.school + "\n" : ""}Sign in: ${window.location.origin}\nEmail: ${creds.email}\nTemporary password: ${creds.temporaryPassword}`;
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      /* clipboard blocked: the text is on screen */
    }
  }
  return (
    <Notice kind="ok">
      <strong>{creds.school ? `${creds.school}: sign-in details` : "Sign-in details"}</strong>
      <div className="credentials">
        Email: {creds.email}
        <br />
        Temporary password: {creds.temporaryPassword}
      </div>
      <p className="small">
        This password is shown only now and is not stored anywhere you can read it. Send it privately. They will be asked to choose their own at first sign-in.
      </p>
      <button onClick={() => void copy()}>{copied ? "Copied" : "Copy details"}</button>{" "}
      <button className="ghost" onClick={onClose}>
        Done
      </button>
    </Notice>
  );
}

function OnboardForm({ onCreated }: { onCreated: (c: Credentials) => void }) {
  const [f, setF] = useState({
    name: "",
    code: "",
    county: "",
    schoolType: "SECONDARY_844" as SchoolType,
    contactEmail: "",
    contactPhone: "",
    firstName: "",
    lastName: "",
    email: "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ school: { name: string; code: string }; admin: { email: string }; temporaryPassword: string }>("/platform/schools", {
        method: "POST",
        body: JSON.stringify({
          name: f.name,
          code: f.code || undefined,
          county: f.county,
          schoolType: f.schoolType,
          contactEmail: f.contactEmail,
          contactPhone: f.contactPhone,
          admin: { firstName: f.firstName, lastName: f.lastName, email: f.email },
        }),
      });
      onCreated({ school: `${r.school.name} (${r.school.code})`, email: r.admin.email, temporaryPassword: r.temporaryPassword });
      setF({ ...f, name: "", code: "", county: "", contactEmail: "", contactPhone: "", firstName: "", lastName: "", email: "" });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="panel" onSubmit={submit}>
      <strong>Onboard a school</strong>
      <p className="muted small">
        Creates the school with its classes, subjects, grade scale and this year's terms already set up, plus a first administrator.
      </p>
      <div className="split">
        <div>
          <Field label="School name">
            <input value={f.name} onChange={set("name")} required minLength={3} />
          </Field>
          <Field label="Type of school">
            <select value={f.schoolType} onChange={set("schoolType")}>
              {SCHOOL_TYPE_OPTIONS.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label} ({c.hint})
                </option>
              ))}
            </select>
          </Field>
          <Field label="County">
            <input value={f.county} onChange={set("county")} />
          </Field>
          <Field label="School code (optional, made for you if blank)">
            <input value={f.code} onChange={set("code")} maxLength={12} placeholder="e.g. MGH417" />
          </Field>
          <Field label="School contact email">
            <input type="email" value={f.contactEmail} onChange={set("contactEmail")} />
          </Field>
          <Field label="School contact phone">
            <input value={f.contactPhone} onChange={set("contactPhone")} />
          </Field>
        </div>
        <div>
          <strong className="small">First administrator</strong>
          <Field label="First name">
            <input value={f.firstName} onChange={set("firstName")} required />
          </Field>
          <Field label="Last name">
            <input value={f.lastName} onChange={set("lastName")} required />
          </Field>
          <Field label="Email (they sign in with this)">
            <input type="email" value={f.email} onChange={set("email")} required />
          </Field>
        </div>
      </div>
      {error && <Notice>{error}</Notice>}
      <button disabled={busy}>{busy ? "Creating..." : "Create school"}</button>
    </form>
  );
}

function SchoolRow({
  s,
  expanded,
  onToggle,
  onStatus,
  onCreds,
}: {
  s: PlatformSchool;
  expanded: boolean;
  onToggle: () => void;
  onStatus: (status: "ACTIVE" | "SUSPENDED") => void;
  onCreds: (c: Credentials) => void;
}) {
  return (
    <>
      <tr>
        <td>
          <strong>{s.name}</strong>
          <div className="muted small">
            {[s.county, s.contactEmail, s.contactPhone].filter(Boolean).join(" · ") || "No contact details"}
          </div>
        </td>
        <td>{s.code}</td>
        <td>{s.schoolType ? schoolTypeLabel(s.schoolType) : s.curriculum === "CBC_CBE" ? "CBC / CBE" : "8-4-4"}</td>
        <td className="num">{s.students}</td>
        <td className="num">{s.staff}</td>
        <td className="num">{s.exams}</td>
        <td>{date(s.lastLoginAt)}</td>
        <td>
          <span className={s.status === "ACTIVE" ? "badge" : "badge warn"}>{s.status === "ACTIVE" ? "Active" : "Suspended"}</span>
          {s.status === "SUSPENDED" && s.suspendedReason && <div className="muted small">{s.suspendedReason}</div>}
        </td>
        <td>
          <button className="link" onClick={onToggle}>
            {expanded ? "Hide access" : "Admin access"}
          </button>{" "}
          {s.status === "ACTIVE" ? (
            <button className="link danger" onClick={() => onStatus("SUSPENDED")}>
              Suspend
            </button>
          ) : (
            <button className="link" onClick={() => onStatus("ACTIVE")}>
              Reactivate
            </button>
          )}
        </td>
      </tr>
      {expanded && (
        <tr>
          <td colSpan={9}>
            <AdminAccess schoolId={s.id} onCreds={onCreds} />
          </td>
        </tr>
      )}
    </>
  );
}

function AdminAccess({ schoolId, onCreds }: { schoolId: string; onCreds: (c: Credentials) => void }) {
  const { data, error, reload } = useFetch<{ users: AdminUser[] }>(`/platform/schools/${schoolId}/admins`);
  const [err, setErr] = useState<string | null>(null);

  async function reset(u: AdminUser) {
    if (!window.confirm(`Reset the password for ${u.email}? Their current password stops working.`)) return;
    setErr(null);
    try {
      const r = await api<{ email: string; temporaryPassword: string }>(`/platform/users/${u.id}/reset-password`, { method: "POST" });
      onCreds(r);
      reload();
    } catch (e) {
      setErr(errorMessage(e));
    }
  }

  if (error) return <Notice>{error}</Notice>;
  if (!data) return <p className="muted">Loading...</p>;
  return (
    <div className="panel">
      {err && <Notice>{err}</Notice>}
      <table>
        <thead>
          <tr>
            <th>Name</th>
            <th>Email</th>
            <th>Role</th>
            <th>Last sign-in</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {data.users.map((u) => (
            <tr key={u.id}>
              <td>
                {u.firstName} {u.lastName}
              </td>
              <td>{u.email}</td>
              <td>{u.role.replace(/_/g, " ").toLowerCase()}</td>
              <td>{u.mustChangePassword && !u.lastLoginAt ? "Not signed in yet" : date(u.lastLoginAt)}</td>
              <td>
                <button className="link" onClick={() => void reset(u)}>
                  Reset password
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
