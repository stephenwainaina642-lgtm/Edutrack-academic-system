import { useEffect, useMemo, useState, type FormEvent } from "react";
import { InviteLinkCard } from "../components/InviteLink";
import { Empty, Field, Notice, Tile, plural } from "../components/ui";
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
  disabledModules?: string[];
  plan?: string | null;
  planLabel?: string | null;
  planCustomised?: boolean;
  accountType?: "SCHOOL" | "INDEPENDENT_TEACHER";
  subscription?: { state: "TRIAL" | "ACTIVE" | "EXPIRED"; daysLeft: number; endsAt: string } | null;
}
interface Overview {
  weeklyActive: number;
  neverSignedIn: number;
  growth: { label: string; count: number }[];
  attention: { schoolId: string; name: string; reason: string }[];
  recent: { id: string; action: string; school: string | null; user: string | null; createdAt: string }[];
}
interface PlanInfo {
  id: string;
  label: string;
  audience: "SCHOOL" | "TEACHER";
  tagline: string;
  modules: string[];
}
interface ModuleInfo {
  id: string;
  label: string;
  description: string;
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

const ACTION_TEXT: Record<string, string> = {
  "school.suspend": "Suspended a school",
  "school.reactivate": "Reactivated a school",
  "school.modules": "Changed a school's modules",
  "invite.accept": "Accepted an invitation",
  "auth.password_changed": "Changed a password",
  "exam.create": "Created an examination",
  "exam.status": "Moved an examination to the next stage",
};
const actionText = (a: string) => ACTION_TEXT[a] ?? a.replace(/[._]/g, " ").replace(/^./, (c) => c.toUpperCase());
const ago = (iso: string) => {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} hr ago`;
  const days = Math.round(hrs / 24);
  return days === 1 ? "yesterday" : `${days} days ago`;
};

const date = (s: string | null) => (s ? new Date(s).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "Never");

/** Platform console for the people who run EduTrack: onboard schools, issue setup links, suspend or reactivate. */
export function Platform() {
  const stats = useFetch<Stats>("/platform/stats");
  const schools = useFetch<{ schools: PlatformSchool[] }>("/platform/schools");
  const overview = useFetch<Overview>("/platform/overview");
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
    void overview.reload();
  }

  function openSchool(id: string) {
    setQ("");
    setTypeFilter("");
    setStatusFilter("");
    setOpen(id);
    setTimeout(() => document.getElementById(`school-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 60);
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
      <header className="masthead">
        <div>
          <h2>Platform overview</h2>
          <p>Every school on EduTrack: who is using it, who needs help, and which modules each school has.</p>
        </div>
        <button className="on-dark" onClick={() => setShowForm((v) => !v)}>
          {showForm ? "Close" : "Onboard a school"}
        </button>
      </header>

      {stats.data && (
        <section className="tiles">
          <Tile value={stats.data.activeSchools} label="Active schools" />
          <Tile value={overview.data?.weeklyActive ?? "–"} label="Signed in this week" />
          <Tile value={stats.data.students.toLocaleString("en-KE")} label="Learners" />
          <Tile value={stats.data.staff.toLocaleString("en-KE")} label="Staff accounts" />
          <Tile value={stats.data.newSchools} label="Joined in the last 30 days" />
          <Tile value={stats.data.suspendedSchools} label="Suspended" />
        </section>
      )}

      {overview.data && stats.data && (
        <section className="dash-grid">
          <div className="panel">
            <strong>Needs attention</strong>
            {overview.data.attention.length === 0 ? (
              <p className="muted small">Every school is active and in good shape.</p>
            ) : (
              <ul className="plain attention">
                {overview.data.attention.slice(0, 6).map((a) => (
                  <li key={a.schoolId}>
                    <div>
                      <span className="strong">{a.name}</span>
                      <div className="muted small">{a.reason}</div>
                    </div>
                    <button className="link" onClick={() => openSchool(a.schoolId)}>
                      Open
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {stats.data.pendingInvites > 0 && <p className="muted small">{plural(stats.data.pendingInvites, "setup link")} waiting to be opened.</p>}
          </div>

          <div className="panel">
            <strong>Schools joined, last six months</strong>
            <GrowthBars growth={overview.data.growth} />
            {byType.length > 0 && (
              <div className="chip-row">
                {byType.map(([t, n]) => (
                  <span className="chip" key={t}>
                    {schoolTypeLabel(t as SchoolType)}: {n}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="panel">
            <strong>Recent activity</strong>
            {overview.data.recent.length === 0 ? (
              <p className="muted small">Nothing yet. Activity from schools appears here.</p>
            ) : (
              <ul className="plain activity">
                {overview.data.recent.map((r) => (
                  <li key={r.id}>
                    <div>
                      {actionText(r.action)}
                      <div className="muted small">{[r.school, r.user].filter(Boolean).join(", ")}</div>
                    </div>
                    <span className="muted small nowrap">{ago(r.createdAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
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
                <th>Modules</th>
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
                  onChanged={reload}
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
    plan: "school_standard",
    access: "LINK" as "LINK" | "PASSWORD",
  });
  const plans = useFetch<{ plans: PlanInfo[] }>("/platform/plans");
  const schoolPlans = (plans.data?.plans ?? []).filter((p) => p.audience === "SCHOOL");
  const chosenPlan = schoolPlans.find((p) => p.id === f.plan);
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
          plan: schoolPlans.length > 0 ? f.plan : undefined,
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
          {schoolPlans.length > 0 && (
            <>
              <Field label="Plan">
                <select value={f.plan} onChange={set("plan")}>
                  {schoolPlans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </Field>
              {chosenPlan && (
                <p className="small muted">
                  {chosenPlan.tagline} Includes {chosenPlan.modules.length} optional {chosenPlan.modules.length === 1 ? "module" : "modules"}. You can change the plan later.
                </p>
              )}
            </>
          )}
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
  onChanged,
}: {
  s: PlatformSchool;
  expanded: boolean;
  onToggle: () => void;
  onStatus: (status: "ACTIVE" | "SUSPENDED") => void;
  onResult: (r: Result) => void;
  onChanged: () => void;
}) {
  return (
    <>
      <tr id={`school-${s.id}`}>
        <td>
          <strong>{s.name}</strong>
          <div className="muted small">{[s.code, s.county].filter(Boolean).join(", ")}</div>
        </td>
        <td>
          {s.schoolType ? schoolTypeLabel(s.schoolType) : s.curriculum === "CBC_CBE" ? "CBC / CBE" : "8-4-4"}
          {s.accountType === "INDEPENDENT_TEACHER" && (
            <div className="small">
              <span className="badge-soft" style={{ marginLeft: 0 }}>
                Independent teacher
              </span>{" "}
              <span className="muted">
                {s.subscription ? (s.subscription.state === "EXPIRED" ? "expired" : `${s.subscription.state === "TRIAL" ? "trial" : "paid"}, ${s.subscription.daysLeft} days left`) : "no subscription"}
              </span>{" "}
              <button
                className="link"
                onClick={async () => {
                  const days = Number(window.prompt("Add how many paid days to this teacher? (1 to 366)", "90"));
                  if (!Number.isInteger(days) || days < 1 || days > 366) return;
                  try {
                    await api(`/platform/schools/${s.id}/subscription/grant`, { method: "POST", body: JSON.stringify({ days }) });
                    onChanged();
                  } catch (e) {
                    window.alert(e instanceof Error ? e.message : "Could not add days");
                  }
                }}
              >
                Add days
              </button>
            </div>
          )}
        </td>
        <td className="num">{s.students}</td>
        <td className="num">{s.staff}</td>
        <td className="num">{s.exams}</td>
        <td>{date(s.lastLoginAt)}</td>
        <td>
          {s.planLabel && <span className="badge">{s.planLabel}</span>}
          {s.planCustomised && <span className="muted small block">Customised</span>}
          {!s.planLabel &&
            (s.disabledModules && s.disabledModules.length > 0 ? (
              <span className="badge warn">{s.disabledModules.length} off</span>
            ) : (
              <span className="muted small">All on</span>
            ))}
        </td>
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
          <td colSpan={9}>
            <ManageSchool s={s} onStatus={onStatus} onResult={onResult} onChanged={onChanged} />
          </td>
        </tr>
      )}
    </>
  );
}

function ManageSchool({
  s,
  onStatus,
  onResult,
  onChanged,
}: {
  s: PlatformSchool;
  onStatus: (status: "ACTIVE" | "SUSPENDED") => void;
  onResult: (r: Result) => void;
  onChanged: () => void;
}) {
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
      <ModulesEditor s={s} onChanged={onChanged} />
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

function GrowthBars({ growth }: { growth: { label: string; count: number }[] }) {
  const max = Math.max(1, ...growth.map((g) => g.count));
  return (
    <div className="trend" role="img" aria-label={`Schools joined per month: ${growth.map((g) => `${g.label} ${g.count}`).join(", ")}`}>
      {growth.map((g) => (
        <div className="trend-col" key={g.label}>
          <span className="small strong">{g.count}</span>
          <div className="trend-bar" style={{ height: `${Math.max(3, (g.count / max) * 96)}px` }} />
          <span className="trend-label">{g.label}</span>
        </div>
      ))}
    </div>
  );
}

/** Turns optional modules on or off for one school. Learners, examinations, marks, results, staff and setup are always on. */
function ModulesEditor({ s, onChanged }: { s: PlatformSchool; onChanged: () => void }) {
  const catalogue = useFetch<{ modules: ModuleInfo[] }>("/platform/modules");
  const planList = useFetch<{ plans: PlanInfo[] }>("/platform/plans");
  const audience = s.accountType === "INDEPENDENT_TEACHER" ? "TEACHER" : "SCHOOL";
  const offered = (planList.data?.plans ?? []).filter((p) => p.audience === audience);
  const [planId, setPlanId] = useState(s.plan ?? "");
  const saved = s.disabledModules ?? [];
  const [off, setOff] = useState<string[]>(saved);
  const savedKey = saved.join(",");
  useEffect(() => {
    setOff(saved);
    setPlanId(s.plan ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedKey, s.plan]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const dirty = off.length !== saved.length || off.some((id) => !saved.includes(id));

  function toggle(id: string) {
    setMsg(null);
    setOff((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  }

  async function applyPlan() {
    const p = offered.find((x) => x.id === planId);
    const ok = window.confirm(
      p
        ? `Give ${s.name} the ${p.label} plan? Its modules change to exactly what ${p.label} includes. Nothing they have entered is deleted.`
        : `Remove the plan name from ${s.name}? Its modules stay as they are.`,
    );
    if (!ok) return;
    setBusy(true);
    setMsg(null);
    try {
      await api(`/platform/schools/${s.id}/plan`, { method: "PUT", body: JSON.stringify({ plan: planId || null }) });
      setMsg({ kind: "ok", text: p ? `${p.label} plan applied.` : "Plan removed." });
      onChanged();
    } catch (e) {
      setMsg({ kind: "error", text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      await api(`/platform/schools/${s.id}/modules`, { method: "PUT", body: JSON.stringify({ disabled: off }) });
      setMsg({ kind: "ok", text: "Modules saved. The school sees the change the next time it loads the app." });
      onChanged();
    } catch (e) {
      setMsg({ kind: "error", text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modules-editor">
      <strong>Plan</strong>
      <div className="toolbar" style={{ margin: "6px 0 2px" }}>
        <select value={planId} onChange={(e) => setPlanId(e.target.value)} disabled={busy || offered.length === 0}>
          <option value="">No plan (modules set by hand)</option>
          {offered.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
        <button onClick={() => void applyPlan()} disabled={busy || planId === (s.plan ?? "")}>
          Apply plan
        </button>
        {s.planCustomised && <span className="muted small">Modules were adjusted by hand after this plan was chosen.</span>}
      </div>
      {offered.find((p) => p.id === planId) && <p className="muted small">{offered.find((p) => p.id === planId)!.tagline}</p>}
      <strong>Modules</strong>
      <p className="muted small">Learners, examinations, marks entry, results, staff and setup are always on. Choose what else this school can use.</p>
      {catalogue.error && <Notice>{catalogue.error}</Notice>}
      <div className="subject-picks">
        {(catalogue.data?.modules ?? []).map((m) => {
          const on = !off.includes(m.id);
          return (
            <label key={m.id} className={`radio-card${on ? " on" : ""}`}>
              <input type="checkbox" checked={on} onChange={() => toggle(m.id)} />
              <span>
                <span className="strong">{m.label}</span>
                <span className="muted small block">{m.description}</span>
              </span>
            </label>
          );
        })}
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <div className="toolbar" style={{ margin: 0 }}>
        <button onClick={() => void save()} disabled={!dirty || busy}>
          {busy ? "Saving..." : "Save modules"}
        </button>
        <button className="ghost" onClick={() => setOff([])} disabled={off.length === 0 || busy}>
          Turn everything on
        </button>
      </div>
    </div>
  );
}
