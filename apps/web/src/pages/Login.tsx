import { useState, type FormEvent } from "react";
import { Icon } from "../components/Icon";
import { Notice } from "../components/ui";
import { useAuth } from "../lib/auth";

const POINTS = [
  "KCSE (8-4-4) grading with mean points, mean grades and subject groups, and CBC / CBE competency levels",
  "Marks entry by teachers, with absent, exempt and missing kept distinct from zero",
  "Class and subject analysis, learner rankings, term reports and printable report cards",
  "Role-based access for administrators, principals, heads of department, examination officers and teachers",
];

export function Login() {
  const { login, notice } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(email, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed");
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
            <div className="brand-sub">Secondary school examination analysis</div>
          </div>
        </div>
        <div>
          <h1>Examination analysis and academic management for Kenyan secondary schools</h1>
          <ul>
            {POINTS.map((p) => (
              <li key={p}>
                <Icon name="check" />
                <span>{p}</span>
              </li>
            ))}
          </ul>
          <div className="flag-rule" aria-hidden="true" />
        </div>
        <p className="small">Learner data is private to each school and visible only to authorised staff.</p>
      </section>
      <main className="login-form-wrap">
        <form className="login-form" onSubmit={onSubmit}>
          <div>
            <h2>Sign in</h2>
            <p className="muted">Use the email and password your school administrator gave you.</p>
          </div>
          <label>
            Email address
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus autoComplete="username" />
          </label>
          <label>
            Password
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
          </label>
          {(error || notice) && <Notice>{error ?? notice}</Notice>}
          <button disabled={busy}>{busy ? "Signing in..." : "Sign in"}</button>
        </form>
      </main>
    </div>
  );
}
