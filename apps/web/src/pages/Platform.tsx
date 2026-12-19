import { useMemo, useState, type FormEvent } from "react";
import { InviteLinkCard } from "../components/InviteLink";
import { Empty, Field, Notice, Tile } from "../components/ui";
import { api } from "../lib/api";
import type { Role } from "../lib/auth";
import { errorMessage, useFetch } from "../lib/hooks";
import { SCHOOL_TYPE_OPTIONS, schoolTypeLabel } from "../lib/schoolTypes";
import type { SchoolType } from "../lib/types";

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
  newSchools: number;
  pendingInvites: number;
  byType: Record<string, number>;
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
interface InviteInfo {
  school: string;
  firstName: string;
  email: string;
  role: Role;
  token: string;
  expiresAt: string;
}
type Result = { kind: "invite"; data: InviteInfo } | { kind: "password"; school?: string; email: string; temporaryPassword: string };

const date = (s: string | null) => (s ? new Date(s).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "Never");

/** Platform console for the people who run EduTrack: onboard schools, issue setup links, suspend or reactivate. */
export function Platform() {
  const stats = useFetch<Stats>("/platform/stats");
  const schools = useFetch<{ schools: PlatformSchool[] }>("/platform/schools");
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");

  function reload() {
    void stats.reload();
    void schools.reload();
  }

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (schools.data?.schools ?? []).filter(
      (s) =>
        (!statusFilter || s.status === statusFilter) &&
        (!typeFilter || s.schoolType === typeFilter) &&
        (!needle || `${s.name} ${s.code} ${s.county ?? ""}`.toLowerCase().includes(needle)),
    );
  }, [schools.data, q, statusFilter, typeFilter]);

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

  const byType = Object.entries(stats.data?.byType ?? {});

  return (
    <>
      <div className="page-head">
        <div>
          <h2>Schools on EduTrack</h2>
          <p className="muted" style={{ margin: 0 }}>
            Onboard a school, give its administrator a setup link, and keep an eye on who is using the system.
          </p>
        </div>
        <button onClick={() => setShowForm((v) => !v)}>{showForm ? "Close" : "Onboard a school"}</button>
      </div>

      {stats.data && (
        <>
          <section className="tiles">
            <Tile value={stats.data.activeSchools} label="Active schools" />
            <Tile value={stats.data.students.toLocaleString("en-KE")} label="Learners" />
            <Tile value={stats.data.staff.toLocaleString("en-KE")} label="Staff accounts" />
            <Tile value={stats.data.newSchools} label="Joined in the last 30 days" />
            <Tile value={stats.data.pendingInvites} label="Setup links waiting" />
            <Tile value={stats.data.suspendedSchools} label="Suspended" />
          </section>
          {byType.length > 0 && (
            <div className="chip-row">
              {byType.map(([t, n]) => (
                <span className="chip" key={t}>
                  {schoolTypeLabel(t as SchoolType)}: {n}
                </span>
              ))}
            </div>
          )}
        </>
      )}

      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {result?.kind === "invite" && <InviteLinkCard {...result.data} onClose={() => setResult(null)} />}
      {result?.kind === "password" && <PasswordCard result={result} onClose={() => setResult(null)} />}

      {showForm && (
        <OnboardForm
          onCreated={(r) => {
            setResult(r);
            setShowForm(false);
            reload();
          }}
        />
      )}

      <div className="filters">
        <input type="search" placeholder="Search by school name, code or county" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search schools" />
        <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} aria-label="Filter by school type">
          <option value="">All types</option>
          {SCHOOL_TYPE_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Filter by status">
          <option value="">Any status</option>
          <option value="ACTIVE">Active</option>
          <option value="SUSPENDED">Suspended</option>
        </select>
      </div>

      {schools.error && <Notice>{schools.error}</Notice>}
      {schools.data && schools.data.schools.length === 0 && <Empty>No schools yet. Choose "Onboard a school" to add the first one.</Empty>}
      {schools.data && schools.data.schools.length > 0 && shown.length === 0 && <Empty>No school matches that search.</Empty>}
      {shown.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>School</th>
                <th>Type</th>
                <th className="num">Learners</th>
                <th className="num">Staff</th>
                <th className="num">Exams</th>
                <th>Last sign-in</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {shown.map((s) => (
                <SchoolRow
                  key={s.id}
                  s={s}
                  expanded={open === s.id}
                  onToggle={() => setOpen(open === s.id ? null : s.id)}
                  onStatus={(st) => void setStatus(s, st)}
                  onResult={setResult}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function PasswordCard({ result, onClose }: { result: Extract<Result, { kind: "password" }>; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const text = `${result.school ? result.school + "\n" : ""}Sign in: ${window.location.origin}\nEmail: ${result.email}\nTemporary password: ${result.temporaryPassword}`;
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
      <strong>{result.school ? `${result.school}: sign-in details` : "Sign-in details"}</strong>
      <div className="credentials">
        Email: {result.email}
        <br />
        Temporary password: {result.temporaryPassword}
      </div>
      <p className="small">Shown only now. Send it privately; they choose their own password at first sign-in.</p>
      <button onClick={() => void copy()}>{copied ? "Copied" : "Copy details"}</button>{" "}
      <button className="ghost" onClick={onClose}>
        Done
      </button>
    </Notice>
  );
}

function OnboardForm({ onCreated }: { onCreated: (r: Result) => void }) {
  const [f, setF] = useState({
    name: "",
    code: "",
    county: "",
    schoolType: "PRIMARY" as SchoolType,
    contactEmail: "",
    contactPhone: "",
    firstName: "",
    lastName: "",
    email: "",
    access: "LINK" as "LINK" | "PASSWORD",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const chosen = SCHOOL_TYPE_OPTIONS.find((o) => o.value === f.schoolType);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api<{
        school: { name: string; code: string };
        admin?: { email: string };
        temporaryPassword?: string;
        invite?: { email: string; firstName: string; role: Role; expiresAt: string };
        inviteToken?: string;
        inviteError?: string;
      }>("/platform/schools", {
        method: "POST",
        body: JSON.stringify({
          name: f.name,
          code: f.code || undefined,
          county: f.county,
          schoolType: f.schoolType,
          contactEmail: f.contactEmail,
          contactPhone: f.contactPhone,
          adminAccess: f.access,
          admin: { firstName: f.firstName, lastName: f.lastName, email: f.email },
        }),
      });
      const label = `${r.school.name} (${r.school.code})`;
      if (r.inviteError) {
        setError(`The school was created, but the setup link could not be made: ${r.inviteError}. Open the school and issue a new one.`);
      } else if (r.invite && r.inviteToken) {
        onCreated({ kind: "invite", data: { school: r.school.name, firstName: r.invite.firstName, email: r.invite.email, role: r.invite.role, token: r.inviteToken, expiresAt: r.invite.expiresAt } });
      } else if (r.admin && r.temporaryPassword) {
        onCreated({ kind: "password", school: label, email: r.admin.email, temporaryPassword: r.temporaryPassword });
      }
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
        The school starts with its classes, learning areas, grade scales and this year's terms already set up, so the administrator can go straight to adding
        staff and learners.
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
                  {c.label}
                </option>
              ))}
            </select>
          </Field>
          {chosen && <p className="small muted">{chosen.hint}</p>}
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
          <label className={f.access === "LINK" ? "radio-card on" : "radio-card"}>
            <input type="radio" name="access" checked={f.access === "LINK"} onChange={() => setF({ ...f, access: "LINK" })} />
            <span>
              <strong>Send a setup link</strong>
              <span className="small muted" style={{ display: "block" }}>
                They open it once and choose their own password. Recommended.
              </span>
            </span>
          </label>
          <label className={f.access === "PASSWORD" ? "radio-card on" : "radio-card"}>
            <input type="radio" name="access" checked={f.access === "PASSWORD"} onChange={() => setF({ ...f, access: "PASSWORD" })} />
            <span>
              <strong>Give a temporary password</strong>
              <span className="small muted" style={{ display: "block" }}>
                You pass the password on; they change it at first sign-in.
              </span>
            </span>
          </label>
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
  onResult,
}: {
  s: PlatformSchool;
  expanded: boolean;
  onToggle: () => void;
  onStatus: (status: "ACTIVE" | "SUSPENDED") => void;
  onResult: (r: Result) => void;
}) {
  return (
    <>
      <tr>
        <td>
          <strong>{s.name}</strong>
          <div className="muted small">{[s.code, s.county, s.contactEmail, s.contactPhone].filter(Boolean).join(" · ")}</div>
        </td>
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
            {expanded ? "Close" : "Manage"}
          </button>
        </td>
      </tr>
      {expanded && (
        <tr>
          <td colSpan={8}>
            <ManageSchool s={s} onStatus={onStatus} onResult={onResult} />
          </td>
        </tr>
      )}
    </>
  );
}

function ManageSchool({ s, onStatus, onResult }: { s: PlatformSchool; onStatus: (status: "ACTIVE" | "SUSPENDED") => void; onResult: (r: Result) => void }) {
  const { data, error, reload } = useFetch<{ users: AdminUser[] }>(`/platform/schools/${s.id}/admins`);
  const [err, setErr] = useState<string | null>(null);
  const [form, setForm] = useState({ firstName: "", lastName: "", email: "" });
  const [showInvite, setShowInvite] = useState(false);

  async function reset(u: AdminUser) {
    if (!window.confirm(`Reset the password for ${u.email}? Their current password stops working.`)) return;
    setErr(null);
    try {
      const r = await api<{ email: string; temporaryPassword: string }>(`/platform/users/${u.id}/reset-password`, { method: "POST" });
      onResult({ kind: "password", school: s.name, ...r });
      reload();
    } catch (e) {
      setErr(errorMessage(e));
    }
  }

  async function invite(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    try {
      const r = await api<{ invite: { email: string; firstName: string; role: Role; expiresAt: string }; token: string }>(`/platform/schools/${s.id}/admin-invite`, {
        method: "POST",
        body: JSON.stringify(form),
      });
      onResult({ kind: "invite", data: { school: s.name, firstName: r.invite.firstName, email: r.invite.email, role: r.invite.role, token: r.token, expiresAt: r.invite.expiresAt } });
      setShowInvite(false);
      setForm({ firstName: "", lastName: "", email: "" });
    } catch (e2) {
      setErr(errorMessage(e2));
    }
  }

  return (
    <div className="panel">
      {err && <Notice>{err}</Notice>}
      {error && <Notice>{error}</Notice>}
      <strong>Administrators</strong>
      {!data ? (
        <p className="muted">Loading...</p>
      ) : data.users.length === 0 ? (
        <p className="muted small">No administrator has joined yet. Send a setup link below.</p>
      ) : (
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
      )}

      {showInvite ? (
        <form onSubmit={invite} className="form-grid">
          <Field label="First name">
            <input value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} required />
          </Field>
          <Field label="Last name">
            <input value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} required />
          </Field>
          <Field label="Email">
            <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
          </Field>
          <div className="toolbar" style={{ margin: 0 }}>
            <button>Create setup link</button>
            <button type="button" className="ghost" onClick={() => setShowInvite(false)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className="toolbar" style={{ margin: 0 }}>
          <button className="ghost" onClick={() => setShowInvite(true)}>
            Send a setup link to an administrator
          </button>
          {s.status === "ACTIVE" ? (
            <button className="ghost danger" onClick={() => onStatus("SUSPENDED")}>
              Suspend school
            </button>
          ) : (
            <button onClick={() => onStatus("ACTIVE")}>Reactivate school</button>
          )}
        </div>
      )}
    </div>
  );
}
