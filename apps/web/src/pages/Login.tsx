import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Icon } from "../components/Icon";
import { Notice } from "../components/ui";
import { useAuth } from "../lib/auth";

const POINTS = [
  "CBC / CBE performance levels from PP1 to Grade 9, and KCSE grading for Forms 1 to 4",
  "Absent, exempt and missing marks are never counted as zero",
  "Class and subject analysis with girls and boys side by side, term reports and printable report cards",
  "Every member of staff sees only what their role needs",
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
          <div className="brand-mark" aria-hidden="true">
            E
          </div>
          <div>
            <div className="brand-name">EduTrack</div>
            <div className="brand-sub">Examination analysis and academic management</div>
          </div>
        </div>
        <svg className="login-graphic" viewBox="0 0 360 240" fill="none" aria-hidden="true">
          <g stroke="rgba(211,170,82,0.55)" strokeWidth="1">
            <path d="M0 200H360M0 150H360M0 100H360M0 50H360" strokeDasharray="2 6" />
          </g>
          <g fill="rgba(255,255,255,0.10)">
            <rect x="18" y="150" width="34" height="50" rx="3" />
            <rect x="68" y="124" width="34" height="76" rx="3" />
            <rect x="118" y="132" width="34" height="68" rx="3" />
            <rect x="168" y="96" width="34" height="104" rx="3" />
            <rect x="218" y="70" width="34" height="130" rx="3" />
            <rect x="268" y="40" width="34" height="160" rx="3" />
          </g>
          <path d="M35 146L85 118L135 126L185 88L235 62L285 30" stroke="#d3aa52" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          <g fill="#0b1f3f" stroke="#d3aa52" strokeWidth="2.5">
            <circle cx="35" cy="146" r="4.5" />
            <circle cx="85" cy="118" r="4.5" />
            <circle cx="135" cy="126" r="4.5" />
            <circle cx="185" cy="88" r="4.5" />
            <circle cx="235" cy="62" r="4.5" />
            <circle cx="285" cy="30" r="4.5" />
          </g>
        </svg>
        <div>
          <h1>Every learner&rsquo;s progress, from PP1 to Form 4</h1>
          <p className="lede">Examination analysis and academic management for schools following the CBC/CBE and 8-4-4 curricula.</p>
          <ul>
            {POINTS.map((p) => (
              <li key={p}>
                <Icon name="check" />
                <span>{p}</span>
              </li>
            ))}
          </ul>
        </div>
        <p className="fineprint">Learner data is private to each school and visible only to authorised staff.</p>
      </section>
      <main className="login-form-wrap">
        <form className="login-form" onSubmit={onSubmit}>
          <div>
            <h2>Sign in</h2>
            <p className="muted">Use the email address and password you set from your invitation link.</p>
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
          <p className="help">Forgot your password? Ask your school administrator to reset it.</p>
          <p className="help">
            Teaching on your own, not through a school? <Link to="/teacher-signup">Start a free trial</Link>.
          </p>
        </form>
      </main>
    </div>
  );
}
