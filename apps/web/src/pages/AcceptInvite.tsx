import { useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Icon } from "../components/Icon";
import { Notice } from "../components/ui";
import { api } from "../lib/api";
import { roleLabel, useAuth, type Role, type User } from "../lib/auth";
import { ROLE_ACCESS } from "../lib/permissions";
import { errorMessage, useFetch } from "../lib/hooks";

interface InvitePreview {
  invite: { school: string; firstName: string; lastName: string; email: string; role: Role; expiresAt: string };
}

/** Where a new member of staff lands from their invitation link and chooses a password. */
export function AcceptInvite() {
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const navigate = useNavigate();
  const { user, startSession, logout } = useAuth();
  const preview = useFetch<InvitePreview>(token ? `/invite/${encodeURIComponent(token)}` : null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mismatch = confirm !== "" && password !== confirm;
  const invite = preview.data?.invite;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (password !== confirm) return setError("The two passwords do not match");
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ token: string; user: User }>(`/invite/${encodeURIComponent(token)}/accept`, { method: "POST", body: JSON.stringify({ password }) });
      startSession(r.token, r.user);
      navigate("/", { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login">
      <section className="login-art">
        <div className="brand">
          <div className="brand-mark">
            <Icon name="book" size={20} />
          </div>
          <div>
            <div className="brand-name">EduTrack</div>
            <div className="brand-sub">Examination analysis and academic management</div>
          </div>
        </div>
        <div>
          <h1>Welcome to your school's EduTrack</h1>
          <p>You will only see the parts of the system your role needs. Your administrator can change this at any time.</p>
          <div className="flag-rule" aria-hidden="true" />
        </div>
        <p className="small">Choose a strong password you do not use anywhere else.</p>
      </section>
      <main className="login-form-wrap">
        <form className="login-form" onSubmit={submit}>
          {!token && <Notice>This link is incomplete. Open the whole link you were sent.</Notice>}
          {token && preview.loading && <p className="muted">Checking your invitation...</p>}
          {token && preview.error && <Notice>{preview.error}</Notice>}
          {invite && (
            <>
              <div>
                <h2>Hello, {invite.firstName}</h2>
                <p className="muted">
                  {invite.school} has invited you as <strong>{roleLabel(invite.role)}</strong>.
                </p>
                <p className="small muted">{ROLE_ACCESS[invite.role]}</p>
              </div>
              {user && (
                <Notice kind="info">
                  You are signed in as {user.email}. Accepting this invitation signs you out of that account.{" "}
                  <button type="button" className="link" onClick={logout}>
                    Sign out now
                  </button>
                </Notice>
              )}
              <label>
                Your email
                <input value={invite.email} readOnly />
              </label>
              <label>
                Choose a password
                <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} autoComplete="new-password" autoFocus />
              </label>
              <label>
                Type it again
                <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required autoComplete="new-password" />
              </label>
              <p className={mismatch ? "small danger-text" : "small muted"}>{mismatch ? "The two passwords do not match." : "At least 8 characters, with a letter and a number."}</p>
              {error && <Notice>{error}</Notice>}
              <button disabled={busy || mismatch || password.length < 8}>{busy ? "Creating your account..." : "Create my account"}</button>
            </>
          )}
        </form>
      </main>
    </div>
  );
}
