import { useCallback, useEffect, useRef, useState } from "react";
import { Notice } from "../components/ui";
import { api } from "../lib/api";
import { errorMessage } from "../lib/hooks";

export interface BillingStatus {
  state: "TRIAL" | "ACTIVE" | "EXPIRED";
  endsAt: string;
  daysLeft: number;
  trialEndsAt: string;
  paidUntil: string | null;
  priceKes: number;
  termDays: number;
  paymentsReady: boolean;
  phoneEnding: string;
  payments: Payment[];
}
interface Payment {
  id: string;
  amount: number;
  status: "PENDING" | "SUCCESS" | "FAILED";
  phoneEnding: string;
  receipt: string | null;
  note: string | null;
  createdAt: string;
  paidAt: string | null;
}

const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric" }) : "");

/** An independent teacher's subscription: how much time is left and paying for the next term by M-Pesa. */
export function Billing() {
  const [status, setStatus] = useState<BillingStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [phone, setPhone] = useState("");
  const [watching, setWatching] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: "ok" | "error" | "info"; text: string } | null>(null);
  const timer = useRef<number | null>(null);

  const load = useCallback(async () => {
    try {
      setStatus(await api<BillingStatus>("/billing/status"));
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => () => void (timer.current && window.clearTimeout(timer.current)), []);

  // After the prompt is sent, check every few seconds for up to two minutes.
  const watch = useCallback(
    (id: string, tries = 0) => {
      timer.current = window.setTimeout(async () => {
        try {
          const r = await api<{ payment: Payment }>(`/billing/payments/${id}`);
          if (r.payment.status === "SUCCESS") {
            setWatching(null);
            setMessage({ kind: "ok", text: "Payment received. Thank you, your access has been extended." });
            return void load();
          }
          if (r.payment.status === "FAILED") {
            setWatching(null);
            setMessage({ kind: "error", text: r.payment.note || "The payment was not completed. You have not been charged." });
            return void load();
          }
        } catch {
          /* keep trying */
        }
        if (tries >= 24) {
          setWatching(null);
          setMessage({ kind: "info", text: "We have not heard back from M-Pesa yet. If money left your account, it will show here shortly. Otherwise you can try again." });
          return void load();
        }
        watch(id, tries + 1);
      }, 5000);
    },
    [load],
  );

  async function pay() {
    setMessage(null);
    try {
      const r = await api<{ payment: Payment }>("/billing/pay", { method: "POST", body: JSON.stringify(phone.trim() ? { phone } : {}) });
      setWatching(r.payment.id);
      setMessage({ kind: "info", text: "Check your phone. Enter your M-Pesa PIN to approve the payment." });
      watch(r.payment.id);
    } catch (e) {
      setMessage({ kind: "error", text: errorMessage(e) });
    }
  }

  if (error) return <Notice>{error}</Notice>;
  if (!status) return <p className="muted">Loading...</p>;

  const headline =
    status.state === "ACTIVE"
      ? `Subscribed until ${date(status.endsAt)}`
      : status.state === "TRIAL"
        ? `Free trial: ${status.daysLeft} day${status.daysLeft === 1 ? "" : "s"} left`
        : "Your access has ended";

  return (
    <>
      <div className="page-head">
        <h2>Subscription</h2>
        <span className={status.state === "EXPIRED" ? "badge warn" : "badge"}>{status.state === "ACTIVE" ? "Active" : status.state === "TRIAL" ? "Trial" : "Expired"}</span>
      </div>
      <div className="panel">
        <strong>{headline}</strong>
        {status.state === "EXPIRED" ? (
          <p className="muted">You can still open and download everything you have entered. Subscribe to add or change records again.</p>
        ) : (
          <p className="muted">
            {status.state === "TRIAL" ? "Your trial ends on " : "Your access runs until "}
            {date(status.endsAt)}. A paid term is added on top of any time you have left.
          </p>
        )}
      </div>

      <div className="panel">
        <strong>Pay for a term</strong>
        {status.paymentsReady ? (
          <>
            <p>
              <b>KES {status.priceKes.toLocaleString("en-KE")}</b> for about {Math.round(status.termDays / 30)} months ({status.termDays} days), paid with M-Pesa.
            </p>
            <label style={{ maxWidth: 320 }}>
              M-Pesa number (leave empty to use the number ending {status.phoneEnding})
              <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0712 345 678" inputMode="tel" />
            </label>
            <div>
              <button onClick={pay} disabled={watching !== null}>
                {watching ? "Waiting for M-Pesa..." : `Pay KES ${status.priceKes.toLocaleString("en-KE")} with M-Pesa`}
              </button>
            </div>
          </>
        ) : (
          <p className="muted">Online payment is not switched on yet. Please check back soon.</p>
        )}
        {message && <Notice kind={message.kind}>{message.text}</Notice>}
      </div>

      {status.payments.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Amount</th>
                <th>Number</th>
                <th>Receipt</th>
                <th>Result</th>
              </tr>
            </thead>
            <tbody>
              {status.payments.map((p) => (
                <tr key={p.id}>
                  <td>{date(p.createdAt)}</td>
                  <td className="num">KES {p.amount.toLocaleString("en-KE")}</td>
                  <td>ends {p.phoneEnding}</td>
                  <td>{p.receipt ?? ""}</td>
                  <td>
                    <span className={p.status === "SUCCESS" ? "badge" : p.status === "FAILED" ? "badge warn" : "pill"}>
                      {p.status === "SUCCESS" ? "Paid" : p.status === "FAILED" ? "Not paid" : "Waiting"}
                    </span>
                    {p.note && <div className="muted small">{p.note}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
