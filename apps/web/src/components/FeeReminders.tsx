import { useMemo, useState } from "react";
import { api } from "../lib/api";
import { errorMessage, useFetch } from "../lib/hooks";
import { kes } from "../lib/money";
import { deliveryView } from "../lib/notifications";
import { Empty, Field, Notice, plural } from "./ui";

interface Preview {
  live: boolean;
  owing: number;
  willSend: number;
  segmentsEach: number;
  unicode: boolean;
  maxNote: number;
  tooMany: boolean;
  limit: number;
  skippedCount: number;
  skipped: { studentId: string; name: string; reason: string }[];
  samples: { name: string; className: string; to: string; balance: number; body: string }[];
}
interface SendResult {
  sent: number;
  failed: number;
  dryRun: number;
  skipped: number;
  failures: { name: string; error: string }[];
}
interface History {
  reminders: {
    id: string;
    createdAt: string;
    recipient: string;
    status: string;
    deliveryStatus: string | null;
    deliveryError: string | null;
    error: string | null;
    learner: string;
    admissionNumber: string;
  }[];
}

const NOTE_KEY = "edutrack.feeReminderNote";
const readNote = () => {
  try {
    return localStorage.getItem(NOTE_KEY) ?? "";
  } catch {
    return "";
  }
};

/** SMS reminders to guardians whose children have a fee balance. Always shows a preview before anything is sent. */
export function FeeReminders({ termId }: { termId: string }) {
  const balances = useFetch<{ balances: { streamId: string; className: string; balance: number }[] }>(`/fees/balances?termId=${termId}`);
  const history = useFetch<History>("/fees/reminders/history");
  const [streamId, setStreamId] = useState("");
  const [minBalance, setMinBalance] = useState(1);
  const [days, setDays] = useState(7);
  const [note, setNote] = useState(readNote);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [result, setResult] = useState<SendResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const classes = useMemo(() => {
    const seen = new Map<string, string>();
    for (const b of balances.data?.balances ?? []) if (!seen.has(b.streamId)) seen.set(b.streamId, b.className);
    return [...seen.entries()].map(([id, label]) => ({ id, label }));
  }, [balances.data]);

  const body = () => ({ termId, streamId: streamId || undefined, minBalance, remindAfterDays: days, note: note.trim() || undefined });

  function changed<T>(set: (v: T) => void) {
    return (v: T) => {
      set(v);
      setPreview(null);
      setResult(null);
    };
  }

  async function runPreview() {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      try {
        localStorage.setItem(NOTE_KEY, note);
      } catch {
        /* remembering the note is a convenience */
      }
      setPreview(await api<Preview>("/fees/reminders/preview", { method: "POST", body: JSON.stringify(body()) }));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    if (!preview) return;
    setBusy(true);
    setError(null);
    try {
      setResult(await api<SendResult>("/fees/reminders/send", { method: "POST", body: JSON.stringify(body()) }));
      setPreview(null);
      await history.reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <section className="panel">
        <strong>Send fee reminders by SMS</strong>
        <p className="small muted">
          Guardians of learners who owe fees get a short text with their child's balance. Nobody is messaged until you check the preview and confirm. Anyone reminded in
          the last few days, without a valid phone, or on the opt-out list is skipped.
        </p>
        <div className="form-grid">
          <Field label="Class">
            <select value={streamId} onChange={(e) => changed(setStreamId)(e.target.value)}>
              <option value="">All classes</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Only balances of at least (KES)">
            <input type="number" min={1} step={100} value={minBalance} onChange={(e) => changed(setMinBalance)(Math.max(1, Math.floor(Number(e.target.value) || 1)))} />
          </Field>
          <Field label="Do not remind again within (days)">
            <input type="number" min={0} max={90} value={days} onChange={(e) => changed(setDays)(Math.min(90, Math.max(0, Math.floor(Number(e.target.value) || 0))))} />
          </Field>
        </div>
        <Field label="How to pay (added to each message)">
          <input
            value={note}
            maxLength={120}
            onChange={(e) => changed(setNote)(e.target.value)}
            placeholder="e.g. Paybill 123456, account is the admission number"
          />
        </Field>
        <div className="toolbar" style={{ margin: 0 }}>
          <button onClick={() => void runPreview()} disabled={busy}>
            {busy && !preview ? "Checking..." : "Preview"}
          </button>
        </div>
        {error && <Notice>{error}</Notice>}
      </section>

      {preview && (
        <section className="panel">
          <strong>Preview</strong>
          {!preview.live && <Notice>SMS is not connected yet, so these will be recorded but not delivered. Add Africa's Talking details to send for real.</Notice>}
          {preview.tooMany && <Notice>That is more than {preview.limit} reminders. Choose one class at a time.</Notice>}
          <p>
            <strong>{plural(preview.willSend, "reminder")}</strong> will be sent, out of {plural(preview.owing, "learner")} owing at least {kes(minBalance)}.
            {preview.skippedCount > 0 && ` ${plural(preview.skippedCount, "learner")} will be skipped.`}
          </p>
          {preview.willSend > 0 && (
            <p className="small muted">
              Each message is {plural(preview.segmentsEach, "text")} long{preview.unicode ? " (special characters make texts shorter; avoid curly quotes and symbols in the note)" : ""}.
            </p>
          )}
          {preview.samples.map((s) => (
            <blockquote key={s.to + s.name} className="sms-sample">
              <div className="small muted">
                To the guardian of {s.name} ({s.className}), {s.to}
              </div>
              {s.body}
            </blockquote>
          ))}
          {preview.skipped.length > 0 && (
            <details>
              <summary>Who will be skipped, and why</summary>
              <div className="table-wrap">
                <table>
                  <tbody>
                    {preview.skipped.map((s) => (
                      <tr key={s.studentId}>
                        <td>{s.name}</td>
                        <td className="muted">{s.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {preview.skippedCount > preview.skipped.length && <p className="small muted">Showing the first {preview.skipped.length}.</p>}
            </details>
          )}
          <div className="toolbar" style={{ margin: 0 }}>
            <button onClick={() => void send()} disabled={busy || preview.willSend === 0 || preview.tooMany}>
              {busy ? "Sending..." : `Send ${plural(preview.willSend, "reminder")}`}
            </button>
            <button className="ghost" onClick={() => setPreview(null)} disabled={busy}>
              Cancel
            </button>
          </div>
        </section>
      )}

      {result && (
        <Notice kind={result.failed > 0 ? "error" : "ok"}>
          {result.sent > 0 && <>Sent {plural(result.sent, "reminder")}. </>}
          {result.dryRun > 0 && <>Recorded {plural(result.dryRun, "reminder")} without sending, because SMS is not connected. </>}
          {result.failed > 0 && <>{plural(result.failed, "reminder")} failed{result.failures[0] ? `, for example ${result.failures[0].name}: ${result.failures[0].error}` : ""}. </>}
          {result.skipped > 0 && <>{plural(result.skipped, "learner")} skipped.</>}
        </Notice>
      )}

      <section className="panel">
        <strong>Recent reminders</strong>
        {history.error && <Notice>{history.error}</Notice>}
        {history.data && history.data.reminders.length === 0 && <Empty>No reminders have been sent yet.</Empty>}
        {history.data && history.data.reminders.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>When</th>
                  <th>Learner</th>
                  <th>Sent to</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {history.data.reminders.map((m) => {
                  const v = deliveryView({ channel: "SMS", status: m.status, deliveryStatus: m.deliveryStatus });
                  return (
                    <tr key={m.id}>
                      <td>{new Date(m.createdAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</td>
                      <td>
                        {m.learner}
                        <div className="muted small">{m.admissionNumber}</div>
                      </td>
                      <td>{m.recipient}</td>
                      <td title={m.deliveryError ?? m.error ?? undefined}>
                        <span className={`pill pill-${v.tone}`}>{v.label}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
