import { useState, type FormEvent } from "react";
import { Empty, Field, Notice } from "../components/ui";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { errorMessage, useFetch } from "../lib/hooks";
import type { TeacherReport } from "../lib/types";

const STATUS_LABEL: Record<TeacherReport["status"], string> = {
  DRAFT: "Draft",
  SUBMITTED: "Awaiting review",
  APPROVED: "Approved",
  RETURNED: "Returned for changes",
};
const STATUS_CLASS: Record<TeacherReport["status"], string> = {
  DRAFT: "s-draft",
  SUBMITTED: "s-marking",
  APPROVED: "s-published",
  RETURNED: "s-closed",
};

function ReportCard({
  report,
  canReview,
  isOwner,
  onChanged,
}: {
  report: TeacherReport;
  canReview: boolean;
  isOwner: boolean;
  onChanged: () => void;
}) {
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function act(path: string, body?: unknown) {
    setBusy(true);
    setError(null);
    try {
      await api(path, { method: "POST", body: body ? JSON.stringify(body) : undefined });
      onChanged();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel">
      <div className="toolbar between">
        <div>
          <strong>{report.title}</strong>
          <div className="muted small">
            {report.author.firstName} {report.author.lastName} · updated {new Date(report.updatedAt).toLocaleDateString("en-GB")}
          </div>
        </div>
        <span className={`pill ${STATUS_CLASS[report.status]}`}>{STATUS_LABEL[report.status]}</span>
      </div>
      <p className="pre">{report.body}</p>
      {report.recommendations && (
        <>
          <strong className="small">Recommendations</strong>
          <p className="pre">{report.recommendations}</p>
        </>
      )}
      {report.reviewNote && <Notice kind="info">Reviewer note: {report.reviewNote}</Notice>}
      {error && <Notice>{error}</Notice>}

      {isOwner && (report.status === "DRAFT" || report.status === "RETURNED") && (
        <button disabled={busy} onClick={() => void act(`/reports/${report.id}/submit`)}>
          Submit to principal
        </button>
      )}
      {canReview && report.status === "SUBMITTED" && (
        <div className="review">
          <Field label="Note to the author (optional)">
            <input value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <div className="row">
            <button disabled={busy} onClick={() => void act(`/reports/${report.id}/review`, { decision: "APPROVED", note: note || undefined })}>
              Approve
            </button>
            <button className="ghost" disabled={busy} onClick={() => void act(`/reports/${report.id}/review`, { decision: "RETURNED", note: note || undefined })}>
              Return for changes
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

export function Reports() {
  const { user } = useAuth();
  const canWrite = user?.role === "TEACHER" || user?.role === "HOD" || user?.role === "EXAM_OFFICER";
  const canReview = user?.role === "PRINCIPAL" || user?.role === "SCHOOL_ADMIN" || user?.role === "SUPER_ADMIN";
  const { data, error, loading, reload } = useFetch<{ reports: TeacherReport[] }>("/reports");

  const [form, setForm] = useState({ title: "", body: "", recommendations: "" });
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  async function create(e: FormEvent) {
    e.preventDefault();
    setMsg(null);
    try {
      await api("/reports", {
        method: "POST",
        body: JSON.stringify({ title: form.title.trim(), body: form.body.trim(), recommendations: form.recommendations.trim() || undefined }),
      });
      setForm({ title: "", body: "", recommendations: "" });
      setMsg({ kind: "ok", text: "Saved as a draft. Submit it when you are ready." });
      void reload();
    } catch (err) {
      setMsg({ kind: "error", text: errorMessage(err) });
    }
  }

  return (
    <>
      <h2>Teacher reports</h2>
      <p className="muted">
        {canReview ? "Review reports submitted by teachers and heads of department." : "Write a report on your classes and send it to the principal for review."}
      </p>

      {canWrite && (
        <details className="panel">
          <summary>Write a report</summary>
          <form onSubmit={create}>
            <Field label="Title">
              <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Form 2 Mathematics, End of Term 3" required />
            </Field>
            <Field label="Report">
              <textarea rows={6} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} placeholder="Performance, strengths, areas of difficulty..." required />
            </Field>
            <Field label="Recommendations (optional)">
              <textarea rows={3} value={form.recommendations} onChange={(e) => setForm({ ...form, recommendations: e.target.value })} />
            </Field>
            <button>Save draft</button>
          </form>
          {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
        </details>
      )}

      {loading && <p className="muted">Loading...</p>}
      {error && <Notice>{error}</Notice>}
      {data && data.reports.length === 0 && <Empty>No reports yet.</Empty>}
      {data?.reports.map((r) => (
        <ReportCard key={r.id} report={r} canReview={canReview} isOwner={canWrite && r.authorId === user?.id} onChanged={() => void reload()} />
      ))}
    </>
  );
}
