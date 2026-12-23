import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { InviteLinkCard } from "../components/InviteLink";
import { StaffImportPanel } from "../components/StaffImportPanel";
import { Empty, Field, Notice, Tile } from "../components/ui";
import { api } from "../lib/api";
import { roleLabel, useAuth, type Role } from "../lib/auth";
import { errorMessage, useFetch, useSetup } from "../lib/hooks";
import { ROLE_ACCESS } from "../lib/permissions";

interface Invite {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: Role;
  expiresAt: string;
  usedAt: string | null;
  createdAt: string;
  status: "PENDING" | "USED" | "EXPIRED" | "REVOKED";
}
interface Issued {
  invite: Invite;
  token: string;
}

const INVITE_ROLES: Role[] = ["TEACHER", "HOD", "EXAM_OFFICER", "REGISTRAR", "BURSAR", "DIRECTOR_OF_STUDIES", "DEPUTY_PRINCIPAL", "PRINCIPAL", "SCHOOL_ADMIN"];
const date = (s: string) => new Date(s).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const STATUS_LABEL = { PENDING: "Waiting", USED: "Joined", EXPIRED: "Expired", REVOKED: "Cancelled" } as const;

/** School administrators invite staff by link and see who has access to what. */
export function Staff() {
  const { user } = useAuth();
  const setup = useSetup();
  const invites = useFetch<{ invites: Invite[] }>("/invites");
  const [form, setForm] = useState({ firstName: "", lastName: "", email: "", role: "TEACHER" as Role });
  const [issued, setIssued] = useState<(Issued & { school: string }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canInviteAdmins = user?.role === "SCHOOL_ADMIN" || user?.role === "PRINCIPAL";
  const roles = INVITE_ROLES.filter((r) => canInviteAdmins || (r !== "PRINCIPAL" && r !== "SCHOOL_ADMIN"));
  const school = user?.school?.name ?? "your school";
  const staff = setup.data?.staff ?? [];
  const list = invites.data?.invites ?? [];
  const waiting = list.filter((i) => i.status === "PENDING").length;

  async function send(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api<Issued>("/invites", { method: "POST", body: JSON.stringify(form) });
      setIssued({ ...r, school });
      setForm({ ...form, firstName: "", lastName: "", email: "" });
      invites.reload();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function renew(i: Invite) {
    setError(null);
    try {
      const r = await api<Issued>(`/invites/${i.id}/renew`, { method: "POST" });
      setIssued({ ...r, school });
      invites.reload();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function cancel(i: Invite) {
    if (!window.confirm(`Cancel the invitation for ${i.firstName} ${i.lastName}? Their link will stop working.`)) return;
    setError(null);
    try {
      await api(`/invites/${i.id}`, { method: "DELETE" });
      invites.reload();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <>
      <h2>Staff and invitations</h2>
      <p className="muted">
        Invite each person by their email. They get a one-time link, choose their own password, and then see only what their role allows. Nobody ever
        needs to be sent a password.
      </p>

      <section className="tiles">
        <Tile value={staff.filter((s) => s.active).length} label="Staff with access" />
        <Tile value={waiting} label="Invitations waiting" />
      </section>

      {error && <Notice>{error}</Notice>}
      {issued && (
        <InviteLinkCard
          school={issued.school}
          firstName={issued.invite.firstName}
          email={issued.invite.email}
          role={issued.invite.role}
          token={issued.token}
          expiresAt={issued.invite.expiresAt}
          onClose={() => setIssued(null)}
        />
      )}

      <form className="panel" onSubmit={send}>
        <strong>Invite a member of staff</strong>
        <div className="form-grid">
          <Field label="First name">
            <input value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} required maxLength={60} />
          </Field>
          <Field label="Last name">
            <input value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} required maxLength={60} />
          </Field>
          <Field label="Email (they sign in with this)">
            <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
          </Field>
          <Field label="Role">
            <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
              {roles.map((r) => (
                <option key={r} value={r}>
                  {roleLabel(r)}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <p className="small muted">{ROLE_ACCESS[form.role]}</p>
        <div className="toolbar" style={{ margin: 0 }}>
          <button disabled={busy}>{busy ? "Creating link..." : "Create invitation link"}</button>
        </div>
        <p className="small muted">
          Teachers and heads of department are given their classes and learning areas under <Link to="/classes">Classes and teachers</Link> after they join.
        </p>
      </form>

      <StaffImportPanel school={school} onDone={() => invites.reload()} />

      <h3>Invitations</h3>
      {invites.loading && !invites.data ? (
        <p className="muted">Loading...</p>
      ) : list.length === 0 ? (
        <Empty>No invitations yet.</Empty>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Role</th>
                <th>Status</th>
                <th>Expires</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((i) => (
                <tr key={i.id}>
                  <td>
                    {i.firstName} {i.lastName}
                    <div className="muted small">{i.email}</div>
                  </td>
                  <td>{roleLabel(i.role)}</td>
                  <td>
                    <span className={i.status === "USED" || i.status === "PENDING" ? "badge" : "badge warn"}>{STATUS_LABEL[i.status]}</span>
                  </td>
                  <td>{i.status === "USED" && i.usedAt ? `Joined ${date(i.usedAt)}` : date(i.expiresAt)}</td>
                  <td>
                    {i.status !== "USED" && (
                      <button className="link" onClick={() => void renew(i)}>
                        New link
                      </button>
                    )}{" "}
                    {i.status === "PENDING" && (
                      <button className="link danger" onClick={() => void cancel(i)}>
                        Cancel
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h3>People with access</h3>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Role</th>
              <th>Department</th>
              <th className="num">Classes taught</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {staff.map((s) => (
              <tr key={s.id}>
                <td>
                  {s.firstName} {s.lastName}
                  <div className="muted small">{s.email}</div>
                </td>
                <td>{roleLabel(s.role as Role)}</td>
                <td>{s.department?.name ?? "–"}</td>
                <td className="num">{s.assignments.length}</td>
                <td>
                  <span className={s.active ? "badge" : "badge warn"}>{s.active ? "Active" : "Deactivated"}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="small muted">To deactivate someone, reset a password or set a department, use Setup, Staff and teaching.</p>
    </>
  );
}
