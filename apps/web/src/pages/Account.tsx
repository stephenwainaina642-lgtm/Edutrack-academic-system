import { useState, type FormEvent } from "react";
import { Field, Notice } from "../components/ui";
import { api, setToken } from "../lib/api";
import { useAuth } from "../lib/auth";
import { errorMessage } from "../lib/hooks";

/** Change your own password. Shown full-screen first time for accounts that were given a temporary one. */
export function Account({ forced = false }: { forced?: boolean }) {
  const { user, refresh, logout } = useAuth();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setMsg(null);
    if (next !== again) return setMsg({ kind: "error", text: "The two new passwords do not match." });
    setBusy(true);
    try {
      const r = await api<{ token?: string }>("/auth/change-password", { method: "POST", body: JSON.stringify({ currentPassword: current, newPassword: next }) });
      // Changing the password ends older sign-ins, so keep this device signed in with the new one.
      if (r.token) setToken(r.token);
      setCurrent("");
      setNext("");
      setAgain("");
      setMsg({ kind: "ok", text: "Password changed." });
      await refresh();
    } catch (err) {
      setMsg({ kind: "error", text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  const form = (
    <form className={forced ? "card" : "panel"} onSubmit={submit} style={forced ? undefined : { maxWidth: 420 }}>
      <h2 style={{ marginTop: 0 }}>{forced ? "Choose your password" : "Change password"}</h2>
      {forced && (
        <p className="muted">
          Hello {user?.firstName}. You signed in with a temporary password. Choose your own before you continue.
        </p>
      )}
      <Field label={forced ? "Temporary password" : "Current password"}>
        <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} required autoComplete="current-password" />
      </Field>
      <Field label="New password (8+ characters, with a letter and a number)">
        <input type="password" value={next} onChange={(e) => setNext(e.target.value)} required minLength={8} autoComplete="new-password" />
      </Field>
      <Field label="New password again">
        <input type="password" value={again} onChange={(e) => setAgain(e.target.value)} required minLength={8} autoComplete="new-password" />
      </Field>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <button disabled={busy}>{busy ? "Saving..." : "Save password"}</button>
      {forced && (
        <button type="button" className="ghost" onClick={logout} style={{ marginLeft: 8 }}>
          Sign out
        </button>
      )}
    </form>
  );

  if (forced) return <main className="center">{form}</main>;
  return (
    <>
      <h2>Account</h2>
      <p className="muted">
        {user?.firstName} {user?.lastName} · {user?.email}
        {user?.school ? ` · ${user.school.name}` : ""}
      </p>
      {form}
    </>
  );
}
