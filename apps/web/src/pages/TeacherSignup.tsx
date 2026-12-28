import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Icon } from "../components/Icon";
import { Notice } from "../components/ui";
import { api, setToken } from "../lib/api";
import { errorMessage } from "../lib/hooks";
import { SCHOOL_TYPE_OPTIONS } from "../lib/schoolTypes";

const POINTS = [
  "Your own classes and learners, kept private to you",
  "Enter marks by hand or import them from Excel or CSV",
  "Class analysis with girls and boys side by side, and printable report cards",
  "CBC performance levels and KCSE grading, set up for you",
];

/** Open to anyone: a teacher working on their own starts a free trial and gets a personal workspace. */
export function TeacherSignup() {
  const [form, setForm] = useState({ firstName: "", lastName: "", email: "", phone: "", password: "", schoolType: "SECONDARY_844", workspaceName: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = { ...form, workspaceName: form.workspaceName.trim() || undefined };
      const r = await api<{ token: string }>("/public/teacher-signup", { method: "POST", body: JSON.stringify(body) });
      setToken(r.token);
      // A fresh load signs in with the new token and opens the workspace.
      window.location.assign("/");
    } catch (err) {
      setError(errorMessage(err));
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
            <div className="brand-sub">For teachers working on their own</div>
          </div>
        </div>
        <div>
          <h1>Analyse your learners&rsquo; examinations, without waiting for a school system</h1>
          <p className="lede">A personal workspace for tutors, private teachers and teachers who keep their own records. Try it free first.</p>
          <ul>
            {POINTS.map((p) => (
              <li key={p}>
                <Icon name="check" />
                <span>{p}</span>
              </li>
            ))}
          </ul>
        </div>
        <p className="fineprint">Your learners&rsquo; records are visible only to you.</p>
      </section>
      <main className="login-form-wrap">
        <form className="login-form" onSubmit={submit}>
          <div>
            <h2>Start your free trial</h2>
            <p className="muted">No payment needed to begin. You can subscribe by M-Pesa when the trial ends.</p>
          </div>
          <div className="grid-form" style={{ margin: 0 }}>
            <label>
              First name
              <input value={form.firstName} onChange={set("firstName")} required maxLength={60} autoComplete="given-name" />
            </label>
            <label>
              Last name
              <input value={form.lastName} onChange={set("lastName")} required maxLength={60} autoComplete="family-name" />
            </label>
          </div>
          <label>
            Email address
            <input type="email" value={form.email} onChange={set("email")} required autoComplete="email" />
          </label>
          <label>
            Mobile number (Safaricom, for M-Pesa)
            <input type="tel" value={form.phone} onChange={set("phone")} required placeholder="0712 345 678" autoComplete="tel" />
          </label>
          <label>
            I teach
            <select value={form.schoolType} onChange={set("schoolType")}>
              {SCHOOL_TYPE_OPTIONS.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label} ({t.hint})
                </option>
              ))}
            </select>
          </label>
          <label>
            Name to print on reports (optional)
            <input value={form.workspaceName} onChange={set("workspaceName")} maxLength={100} placeholder="Your name, or your tuition centre" />
          </label>
          <label>
            Password (8+ characters, with a letter and a number)
            <input type="password" value={form.password} onChange={set("password")} required minLength={8} maxLength={72} autoComplete="new-password" />
          </label>
          {error && <Notice>{error}</Notice>}
          <button disabled={busy}>{busy ? "Creating your workspace..." : "Create my workspace"}</button>
          <p className="help">
            Already have an account? <Link to="/">Sign in</Link>. Working in a school? Ask your school administrator for an invitation link instead.
          </p>
        </form>
      </main>
    </div>
  );
}
