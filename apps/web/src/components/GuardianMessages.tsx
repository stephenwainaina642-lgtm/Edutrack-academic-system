import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { errorMessage, useFetch } from "../lib/hooks";
import { deliveryView } from "../lib/notifications";
import { LEADERSHIP } from "../lib/permissions";
import { Notice } from "./ui";

type Channel = "SMS" | "EMAIL";

interface Preview {
  channel: Channel;
  live: boolean;
  willSend: number;
  alreadySent: number;
  skipped: { studentId: string; name: string; reason: string }[];
  skippedCount: number;
  samples: { name: string; to: string; subject?: string; body: string }[];
  tooMany: boolean;
}

interface SendResult {
  sent: number;
  failed: number;
  dryRun: number;
  skipped: number;
  failures: { name: string; error: string }[];
}

interface History {
  messages: { id: string; createdAt: string; channel: Channel; recipient: string; status: string; error: string | null; deliveryStatus: string | null; deliveredAt: string | null; deliveryError: string | null; learner: string; admissionNumber: string }[];
}


export function GuardianMessages({ examId, streamId, className }: { examId: string; streamId: string; className: string }) {
  const [channel, setChannel] = useState<Channel>("SMS");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [resend, setResend] = useState(false);
  const [result, setResult] = useState<SendResult | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [showOptOuts, setShowOptOuts] = useState(false);
  const { user } = useAuth();
  const canManageOptOuts = !!user && (LEADERSHIP as readonly string[]).includes(user.role);
  const history = useFetch<History>(showHistory ? `/messages?examId=${examId}` : null);

  const body = { examId, channel, ...(streamId ? { streamId } : {}) };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setPreview(null);
    setResult(null);
    api<Preview>("/messages/results/preview", { method: "POST", body: JSON.stringify(body) })
      .then((p) => !cancelled && setPreview(p))
      .catch((e) => !cancelled && setError(errorMessage(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [examId, streamId, channel]);

  const count = preview ? preview.willSend + (resend ? preview.alreadySent : 0) : 0;

  async function send() {
    if (!preview) return;
    const what = channel === "SMS" ? "SMS" : "email";
    const where = preview.live ? "" : " (delivery is not set up, so they will only be recorded)";
    if (!window.confirm(`Send ${count} ${what} message${count === 1 ? "" : "s"} to guardians for ${className}${where}?`)) return;
    setSending(true);
    setError(null);
    try {
      setResult(await api<SendResult>("/messages/results/send", { method: "POST", body: JSON.stringify({ ...body, resend }) }));
      if (showHistory) void history.reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="panel">
      <div className="toolbar between">
        <strong>Message guardians: {className}</strong>
        <div className="row">
          <label className="field inline">
            <span>Send by</span>
            <select value={channel} onChange={(e) => setChannel(e.target.value as Channel)}>
              <option value="SMS">SMS</option>
              <option value="EMAIL">Email</option>
            </select>
          </label>
        </div>
      </div>

      {loading && <p className="muted small">Checking who can be reached...</p>}
      {error && <Notice>{error}</Notice>}

      {preview && (
        <>
          {!preview.live && (
            <Notice kind="info">
              {channel === "SMS" ? "SMS" : "Email"} delivery is not set up on this server yet, so sending will only record the messages. See the README under "Guardian messaging" to switch it on.
            </Notice>
          )}
          <p>
            <strong>{preview.willSend}</strong> guardian{preview.willSend === 1 ? "" : "s"} will receive results.
            {preview.alreadySent > 0 && <> {preview.alreadySent} already received them.</>}
            {preview.skippedCount > 0 && <> {preview.skippedCount} cannot be reached.</>}
          </p>
          {preview.samples.length > 0 && (
            <div className="sample">
              <div className="muted small">Example of what a guardian receives (to {preview.samples[0].name}'s guardian, {preview.samples[0].to}):</div>
              {preview.samples[0].subject && <div className="strong">{preview.samples[0].subject}</div>}
              <pre>{preview.samples[0].body}</pre>
            </div>
          )}
          {preview.skippedCount > 0 && (
            <details>
              <summary className="small">Who cannot be reached ({preview.skippedCount})</summary>
              <ul className="plain small">
                {preview.skipped.map((s) => (
                  <li key={s.studentId}>
                    {s.name}: {s.reason}
                  </li>
                ))}
                {preview.skippedCount > preview.skipped.length && <li>...and {preview.skippedCount - preview.skipped.length} more</li>}
              </ul>
            </details>
          )}
          {preview.tooMany && <Notice>That is more than 500 messages. Choose a single class above to send in smaller batches.</Notice>}
          {preview.alreadySent > 0 && (
            <label className="check">
              <input type="checkbox" checked={resend} onChange={(e) => setResend(e.target.checked)} />
              <span>Send again to the {preview.alreadySent} who already received it</span>
            </label>
          )}
          <div className="row">
            <button onClick={() => void send()} disabled={sending || count === 0 || preview.tooMany}>
              {sending ? "Sending..." : `Send to ${count}`}
            </button>
            <button className="ghost" onClick={() => setShowHistory((v) => !v)}>
              {showHistory ? "Hide history" : "Message history"}
            </button>
            {canManageOptOuts && channel === "SMS" && (
              <button className="ghost" onClick={() => setShowOptOuts((v) => !v)}>
                {showOptOuts ? "Hide opt-outs" : "Guardians who opted out"}
              </button>
            )}
          </div>
        </>
      )}

      {result && (
        <Notice kind={result.failed ? "error" : "ok"}>
          {result.sent > 0 && <>Sent {result.sent}. </>}
          {result.dryRun > 0 && <>Recorded {result.dryRun} (delivery not set up). </>}
          {result.failed > 0 && <>{result.failed} failed. </>}
          {result.sent + result.dryRun + result.failed === 0 && <>Nothing to send. </>}
          {result.failures.length > 0 && (
            <ul className="plain">
              {result.failures.slice(0, 10).map((f, i) => (
                <li key={i}>
                  {f.name}: {f.error}
                </li>
              ))}
            </ul>
          )}
        </Notice>
      )}

      {showOptOuts && canManageOptOuts && <OptOuts />}

      {showHistory && (
        <div className="table-wrap">
          {history.loading && <p className="muted small">Loading...</p>}
          {history.error && <Notice>{history.error}</Notice>}
          {history.data && history.data.messages.length === 0 && <p className="empty">No messages sent for this exam yet.</p>}
          {history.data && history.data.messages.length > 0 && (
            <table>
              <thead>
                <tr>
                  <th>When</th>
                  <th>Learner</th>
                  <th>To</th>
                  <th>Via</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {history.data.messages.map((m) => (
                  <tr key={m.id}>
                    <td>{new Date(m.createdAt).toLocaleString("en-GB")}</td>
                    <td>
                      {m.learner} <span className="muted small">({m.admissionNumber})</span>
                    </td>
                    <td>{m.recipient}</td>
                    <td>{m.channel === "SMS" ? "SMS" : "Email"}</td>
                    <td title={m.deliveryError ?? m.error ?? undefined}>
                      <span className={`pill pill-${deliveryView(m).tone}`}>{deliveryView(m).label}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
      <p className="muted small">
        Only send results to the guardian contact the school has on record, and only for published results. Every message is logged.
      </p>
    </section>
  );
}

interface OptOutList {
  optOuts: { id: string; phone: string; note: string | null; createdAt: string }[];
}

/** Numbers that must never get an SMS from the school, for example after a guardian asks to stop. */
function OptOuts() {
  const list = useFetch<OptOutList>("/messages/opt-outs");
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function add() {
    setBusy(true);
    setError(null);
    try {
      await api("/messages/opt-outs", { method: "POST", body: JSON.stringify({ phone, note: note || undefined }) });
      setPhone("");
      setNote("");
      await list.reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    setError(null);
    try {
      await api(`/messages/opt-outs/${id}`, { method: "DELETE" });
      await list.reload();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <div className="subpanel">
      <h3>Guardians who opted out of SMS</h3>
      <p className="muted small">These numbers are skipped when results are sent. Add a number when a guardian asks to stop.</p>
      {error && <Notice>{error}</Notice>}
      {list.error && <Notice>{list.error}</Notice>}
      <div className="row">
        <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone, e.g. 0712 345 678" aria-label="Phone number" />
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" aria-label="Note" maxLength={200} />
        <button onClick={() => void add()} disabled={busy || !phone.trim()}>
          Add to list
        </button>
      </div>
      {list.data && list.data.optOuts.length === 0 && <p className="empty">No numbers on the list.</p>}
      {list.data && list.data.optOuts.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Phone</th>
                <th>Note</th>
                <th>Added</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.data.optOuts.map((o) => (
                <tr key={o.id}>
                  <td>{o.phone}</td>
                  <td>{o.note ?? ""}</td>
                  <td>{new Date(o.createdAt).toLocaleDateString("en-GB")}</td>
                  <td>
                    <button className="ghost" onClick={() => void remove(o.id)}>
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
