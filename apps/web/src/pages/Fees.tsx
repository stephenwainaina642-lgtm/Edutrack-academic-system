import { useEffect, useMemo, useState } from "react";
import { FeeReminders } from "../components/FeeReminders";
import { Empty, Field, Notice, Tabs, Tile, plural } from "../components/ui";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { downloadCsv, safeFilename } from "../lib/download";
import { errorMessage, useFetch, useSetup } from "../lib/hooks";
import { moduleOn } from "../lib/modules";
import { kes } from "../lib/money";
import { FEE_STRUCTURE, LEADERSHIP, allowed } from "../lib/permissions";
import type {
  BalanceRow,
  FeeApplies,
  FeeItem,
  FeeLearner,
  FeeReceipt,
  FeeStatus,
  FeeSummary,
  PayMethod,
  StudentListItem,
} from "../lib/types";

type Tab = "overview" | "balances" | "learner" | "reminders" | "structure";
type Msg = { kind: "ok" | "error"; text: string } | null;

const METHOD: Record<PayMethod, string> = { CASH: "Cash", MPESA: "M-Pesa", BANK: "Bank", CHEQUE: "Cheque", OTHER: "Other" };
const APPLIES: Record<FeeApplies, string> = { ALL: "Everyone", BOARDERS: "Boarders only", DAY_SCHOLARS: "Day scholars only" };
const STATUS: Record<FeeStatus, string> = { PAID: "Paid", PART: "Part paid", UNPAID: "Not paid", OVERPAID: "Paid ahead", NO_FEES: "No fees set" };
const today = () => new Date().toISOString().slice(0, 10);

export function Fees() {
  const { user } = useAuth();
  const canLead = allowed(user?.role, LEADERSHIP);
  // The bursar keeps the fee structure; waivers and voiding a receipt stay with leadership.
  const canStructure = allowed(user?.role, FEE_STRUCTURE);
  const setup = useSetup();
  const [tab, setTab] = useState<Tab>("overview");
  const [termId, setTermId] = useState("");
  const [focus, setFocus] = useState<string | null>(null);

  const terms = useMemo(
    () => (setup.data?.academicYears ?? []).flatMap((y) => y.terms.map((t) => ({ id: t.id, label: `${t.name} ${y.name}`, current: y.current }))),
    [setup.data],
  );
  useEffect(() => {
    if (!termId && terms.length > 0) setTermId((terms.find((t) => t.current) ?? terms[0]).id);
  }, [terms, termId]);

  const openLearner = (id: string) => {
    setFocus(id);
    setTab("learner");
  };

  return (
    <>
      <h2>School fees</h2>
      <p className="muted">Fee structure, payments with numbered receipts, balances with arrears, waivers and statements. Amounts are whole shillings.</p>
      <div className="toolbar">
        <Field label="Term">
          <select value={termId} onChange={(e) => setTermId(e.target.value)}>
            {terms.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Tabs
        tabs={[
          { id: "overview", label: "Overview" },
          { id: "balances", label: "Balances" },
          { id: "learner", label: "Learner account" },
          ...(moduleOn(user, "guardian_messages") ? [{ id: "reminders" as const, label: "Reminders" }] : []),
          { id: "structure", label: "Fee structure" },
        ]}
        value={tab}
        onChange={setTab}
      />
      {setup.loading && <p className="muted">Loading...</p>}
      {!setup.loading && terms.length === 0 && <Empty>Add an academic year and its terms under Setup first.</Empty>}
      {termId && tab === "overview" && <Overview termId={termId} />}
      {termId && tab === "balances" && <Balances termId={termId} onOpen={openLearner} />}
      {termId && tab === "learner" && <Learner termId={termId} canLead={canLead} focus={focus} school={setup.data?.school} />}
      {termId && tab === "reminders" && <FeeReminders termId={termId} />}
      {termId && tab === "structure" && <Structure termId={termId} terms={terms} canLead={canStructure} />}
    </>
  );
}

// ---- Overview ---------------------------------------------------------------------------------------

function Overview({ termId }: { termId: string }) {
  const s = useFetch<FeeSummary>(`/fees/summary?termId=${termId}`);
  const d = s.data;
  if (s.error) return <Notice>{s.error}</Notice>;
  if (!d) return <p className="muted">Loading...</p>;
  if (d.expected === 0 && d.collected === 0) {
    return <Empty>No fees have been set for this term. Open Fee structure to add them, or copy last term's.</Empty>;
  }
  return (
    <>
      <div className="tiles">
        <Tile value={kes(d.expected)} label="Expected this term" />
        <Tile value={kes(d.collected)} label="Collected" />
        <Tile value={kes(d.outstanding)} label={`Owed, including earlier terms (${plural(d.owing, "learner")})`} />
        <Tile value={d.collectionRate === null ? "-" : `${d.collectionRate}%`} label="Collection rate" />
      </div>
      <div className="dash-grid">
        <section className="panel">
          <h3>By class</h3>
          <div className="progress-list">
            {d.byClass.map((c) => {
              const pctPaid = c.expected > 0 ? Math.min(100, Math.round((c.collected / c.expected) * 100)) : 0;
              return (
                <div key={c.className} className="progress-row">
                  <span className="progress-name">{c.className}</span>
                  <div className="progress">
                    <span style={{ width: `${pctPaid}%` }} />
                  </div>
                  <span className="muted small">
                    {pctPaid}% · {c.owing} owing
                  </span>
                </div>
              );
            })}
          </div>
        </section>
        <section className="panel">
          <h3>How it was paid</h3>
          {d.byMethod.length === 0 ? (
            <Empty>No payments yet.</Empty>
          ) : (
            <table>
              <tbody>
                {d.byMethod.map((m) => (
                  <tr key={m.method}>
                    <td>{METHOD[m.method]}</td>
                    <td className="num">{plural(m.count, "payment")}</td>
                    <td className="num">
                      <strong>{kes(m.amount)}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {d.recent.length > 0 && (
            <>
              <h3 style={{ marginTop: 18 }}>Latest payments</h3>
              <ul className="activity">
                {d.recent.map((p) => (
                  <li key={p.id}>
                    <strong>{kes(p.amount)}</strong> from {p.learner}
                    <span className="muted small"> · {p.receiptNo}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      </div>
    </>
  );
}

// ---- Balances -----------------------------------------------------------------------------------------

function Balances({ termId, onOpen }: { termId: string; onOpen: (id: string) => void }) {
  const setup = useSetup();
  const data = useFetch<{ balances: BalanceRow[] }>(`/fees/balances?termId=${termId}`);
  const [owingOnly, setOwingOnly] = useState(true);
  const [cls, setCls] = useState("");
  const [q, setQ] = useState("");
  const classes = useMemo(() => [...new Set((data.data?.balances ?? []).map((b) => b.className))], [data.data]);
  const rows = (data.data?.balances ?? []).filter(
    (b) =>
      (!owingOnly || b.balance > 0) &&
      (!cls || b.className === cls) &&
      (!q || b.name.toLowerCase().includes(q.toLowerCase()) || b.admissionNumber.toLowerCase().includes(q.toLowerCase())),
  );
  const total = rows.reduce((n, r) => n + Math.max(0, r.balance), 0);

  function exportCsv() {
    const esc = (v: string | number | null) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const head = ["Admission no", "Name", "Class", "Guardian", "Guardian phone", "Fees this term", "Paid this term", "Total owed"];
    const lines = rows.map((r) => [r.admissionNumber, r.name, r.className, r.guardianName, r.guardianPhone, r.charged + r.adjustments, r.paid, r.balance].map(esc).join(","));
    downloadCsv(`${safeFilename(`${setup.data?.school.name ?? "School"} fee balances`)}.csv`, [head.map(esc).join(","), ...lines].join("\r\n"));
  }

  return (
    <>
      <div className="toolbar between">
        <div className="toolbar" style={{ margin: 0 }}>
          <Field label="Class">
            <select value={cls} onChange={(e) => setCls(e.target.value)}>
              <option value="">All classes</option>
              {classes.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Field>
          <Field label="Search">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or admission no" />
          </Field>
          <label className="check">
            <input type="checkbox" checked={owingOnly} onChange={(e) => setOwingOnly(e.target.checked)} /> Only learners who owe
          </label>
        </div>
        <button className="ghost" disabled={rows.length === 0} onClick={exportCsv}>
          Export CSV
        </button>
      </div>
      {data.error && <Notice>{data.error}</Notice>}
      {data.loading && <p className="muted">Loading...</p>}
      {data.data && rows.length === 0 && <Empty>{owingOnly ? "Nobody owes anything for these filters." : "No learners match."}</Empty>}
      {rows.length > 0 && (
        <>
          <p className="muted">
            {plural(rows.length, "learner")}, {kes(total)} owed in total.
          </p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Adm no</th>
                  <th>Learner</th>
                  <th>Class</th>
                  <th>Guardian phone</th>
                  <th className="num">This term</th>
                  <th className="num">Paid</th>
                  <th className="num">Total owed</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.studentId}>
                    <td>{r.admissionNumber}</td>
                    <td>
                      <button className="link" onClick={() => onOpen(r.studentId)}>
                        {r.name}
                      </button>
                    </td>
                    <td>{r.className}</td>
                    <td>{r.guardianPhone ?? <span className="muted">none</span>}</td>
                    <td className="num">{kes(r.charged + r.adjustments)}</td>
                    <td className="num">{kes(r.paid)}</td>
                    <td className="num">
                      <strong>{kes(r.balance)}</strong>
                    </td>
                    <td>{STATUS[r.status]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}

// ---- One learner ----------------------------------------------------------------------------------------

function Learner({
  termId,
  canLead,
  focus,
  school,
}: {
  termId: string;
  canLead: boolean;
  focus: string | null;
  school: { name: string; county: string | null } | undefined;
}) {
  const students = useFetch<{ students: StudentListItem[] }>("/students");
  const [q, setQ] = useState("");
  const [id, setId] = useState<string | null>(focus);
  useEffect(() => setId(focus), [focus]);

  const matches = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (needle.length < 2) return [];
    return (students.data?.students ?? [])
      .filter((s) => `${s.firstName} ${s.lastName} ${s.admissionNumber}`.toLowerCase().includes(needle))
      .slice(0, 8);
  }, [q, students.data]);

  const acct = useFetch<FeeLearner>(id ? `/fees/learner/${id}` : null);
  const a = acct.data;
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const [pay, setPay] = useState({ amount: "", method: "MPESA" as PayMethod, reference: "", paidAt: today(), note: "" });
  const [adj, setAdj] = useState({ amount: "", reason: "" });

  async function run(fn: () => Promise<string | void>) {
    setBusy(true);
    setMsg(null);
    try {
      const ok = await fn();
      if (ok) setMsg({ kind: "ok", text: ok });
      acct.reload();
    } catch (e) {
      setMsg({ kind: "error", text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  const receipt = async (paymentId: string) => {
    const r = await api<FeeReceipt>(`/fees/payments/${paymentId}/receipt`);
    const { downloadReceipt } = await import("../lib/pdfFees");
    downloadReceipt(r);
  };

  return (
    <>
      <div className="toolbar">
        <Field label="Find a learner">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or admission number" />
        </Field>
      </div>
      {matches.length > 0 && (
        <ul className="picklist">
          {matches.map((s) => (
            <li key={s.id}>
              <button
                className="link"
                onClick={() => {
                  setId(s.id);
                  setQ("");
                  setMsg(null);
                }}
              >
                {s.firstName} {s.lastName}
              </button>
              <span className="muted small">
                {" "}
                {s.admissionNumber} · {s.stream.classLevel.name} {s.stream.name}
              </span>
            </li>
          ))}
        </ul>
      )}
      {!id && <Empty>Search for a learner to see their account and record a payment.</Empty>}
      {acct.error && <Notice>{acct.error}</Notice>}
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {a && (
        <>
          <section className="panel">
            <div className="toolbar between" style={{ margin: 0 }}>
              <div>
                <h3 style={{ margin: 0 }}>{a.student.name}</h3>
                <p className="muted" style={{ margin: "2px 0 0" }}>
                  Adm no {a.student.admissionNumber} · {a.student.className} · {a.student.residence === "BOARDING" ? "Boarder" : "Day scholar"}
                  {a.student.guardianPhone ? ` · ${a.student.guardianPhone}` : ""}
                </p>
              </div>
              <button
                className="ghost"
                onClick={async () => {
                  const { downloadFeeStatement } = await import("../lib/pdfFees");
                  downloadFeeStatement({ name: school?.name ?? "School", county: school?.county ?? null }, a);
                }}
              >
                Statement PDF
              </button>
            </div>
            <div className="table-wrap" style={{ marginTop: 12 }}>
              <table>
                <thead>
                  <tr>
                    <th>Term</th>
                    <th className="num">Fees</th>
                    <th className="num">Waivers</th>
                    <th className="num">Paid</th>
                    <th className="num">Term balance</th>
                    <th className="num">Total owed</th>
                  </tr>
                </thead>
                <tbody>
                  {a.statement
                    .filter((r) => r.charged !== 0 || r.paid !== 0 || r.adjustments !== 0 || r.termId === termId)
                    .map((r) => (
                      <tr key={r.termId} className={r.termId === termId ? "row-dirty" : ""}>
                        <td>{r.term}</td>
                        <td className="num">{kes(r.charged)}</td>
                        <td className="num">{r.adjustments ? kes(r.adjustments) : ""}</td>
                        <td className="num">{kes(r.paid)}</td>
                        <td className="num">{kes(r.balance)}</td>
                        <td className="num">
                          <strong>{kes(r.cumulative)}</strong>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </section>

          <div className="dash-grid" style={{ marginTop: 18 }}>
            <section className="panel">
              <h3>Record a payment</h3>
              <div className="form-grid">
                <Field label="Amount (KES)">
                  <input inputMode="numeric" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value.replace(/[^\d]/g, "") })} placeholder="10000" />
                </Field>
                <Field label="Paid by">
                  <select value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value as PayMethod })}>
                    {(Object.keys(METHOD) as PayMethod[]).map((m) => (
                      <option key={m} value={m}>
                        {METHOD[m]}
                      </option>
                    ))}
                  </select>
                </Field>
                {pay.method !== "CASH" && pay.method !== "OTHER" && (
                  <Field label={pay.method === "MPESA" ? "M-Pesa code" : pay.method === "BANK" ? "Bank slip no" : "Cheque no"}>
                    <input value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} maxLength={60} />
                  </Field>
                )}
                <Field label="Date paid">
                  <input type="date" value={pay.paidAt} max={today()} onChange={(e) => setPay({ ...pay, paidAt: e.target.value })} />
                </Field>
                <Field label="Note (optional)">
                  <input value={pay.note} onChange={(e) => setPay({ ...pay, note: e.target.value })} maxLength={200} />
                </Field>
              </div>
              <button
                disabled={busy || !pay.amount}
                onClick={() =>
                  run(async () => {
                    const r = await api<{ id: string; receiptNo: string }>("/fees/payments", {
                      method: "POST",
                      body: JSON.stringify({
                        studentId: a.student.id,
                        termId,
                        amount: Number(pay.amount),
                        method: pay.method,
                        reference: pay.reference || undefined,
                        paidAt: pay.paidAt || undefined,
                        note: pay.note || undefined,
                      }),
                    });
                    setPay({ amount: "", method: pay.method, reference: "", paidAt: today(), note: "" });
                    await receipt(r.id);
                    return `Recorded as receipt ${r.receiptNo}. The receipt has been downloaded.`;
                  })
                }
              >
                Record payment
              </button>
            </section>

            {canLead && (
              <section className="panel">
                <h3>Waiver or correction</h3>
                <p className="muted">A negative amount reduces what the learner owes, such as a bursary. A positive amount adds a charge. Both are kept on the account with the reason.</p>
                <div className="form-grid">
                  <Field label="Amount (KES)">
                    <input value={adj.amount} onChange={(e) => setAdj({ ...adj, amount: e.target.value.replace(/[^\d-]/g, "") })} placeholder="-5000" />
                  </Field>
                  <Field label="Reason">
                    <input value={adj.reason} onChange={(e) => setAdj({ ...adj, reason: e.target.value })} maxLength={200} placeholder="County bursary" />
                  </Field>
                </div>
                <button
                  className="ghost"
                  disabled={busy || !adj.amount || adj.reason.trim().length < 3}
                  onClick={() =>
                    run(async () => {
                      await api("/fees/adjustments", {
                        method: "POST",
                        body: JSON.stringify({ studentId: a.student.id, termId, amount: Number(adj.amount), reason: adj.reason }),
                      });
                      setAdj({ amount: "", reason: "" });
                      return "Adjustment recorded.";
                    })
                  }
                >
                  Save adjustment
                </button>
                {a.adjustments.length > 0 && (
                  <ul className="activity" style={{ marginTop: 12 }}>
                    {a.adjustments.map((x) => (
                      <li key={x.id}>
                        <strong>{kes(x.amount)}</strong> {x.reason}
                        <span className="muted small"> · {x.createdBy}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}
          </div>

          <h3 style={{ marginTop: 22 }}>Payments</h3>
          {a.payments.length === 0 ? (
            <Empty>No payments recorded.</Empty>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Receipt</th>
                    <th>Date</th>
                    <th>Paid by</th>
                    <th>Reference</th>
                    <th className="num">Amount</th>
                    <th>Recorded by</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {a.payments.map((p) => (
                    <tr key={p.id} className={p.voidedAt ? "row-error" : ""}>
                      <td>{p.receiptNo}</td>
                      <td>{new Date(p.paidAt).toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Nairobi" })}</td>
                      <td>{METHOD[p.method]}</td>
                      <td>{p.reference ?? ""}</td>
                      <td className="num">
                        {p.voidedAt ? <s>{kes(p.amount)}</s> : kes(p.amount)}
                        {p.voidedAt && <div className="muted small">Voided: {p.voidReason}</div>}
                      </td>
                      <td>{p.recordedBy}</td>
                      <td>
                        <button className="link" onClick={() => run(async () => receipt(p.id))}>
                          Receipt
                        </button>
                        {canLead && !p.voidedAt && (
                          <button
                            className="link danger"
                            onClick={() => {
                              const reason = window.prompt(`Why is ${p.receiptNo} being voided?`);
                              if (reason && reason.trim().length >= 3) {
                                void run(async () => {
                                  await api(`/fees/payments/${p.id}/void`, { method: "POST", body: JSON.stringify({ reason }) });
                                  return `${p.receiptNo} voided.`;
                                });
                              }
                            }}
                          >
                            Void
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </>
  );
}

// ---- Fee structure ------------------------------------------------------------------------------------------

function Structure({ termId, terms, canLead }: { termId: string; terms: { id: string; label: string }[]; canLead: boolean }) {
  const setup = useSetup();
  const items = useFetch<{ items: FeeItem[] }>(`/fees/items?termId=${termId}`);
  const [draft, setDraft] = useState({ name: "", amount: "", classLevelId: "", appliesTo: "ALL" as FeeApplies });
  const [from, setFrom] = useState("");
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const levels = [...(setup.data?.classLevels ?? [])].sort((a, b) => a.order - b.order);
  const list = items.data?.items ?? [];

  async function run(fn: () => Promise<string | void>) {
    setBusy(true);
    setMsg(null);
    try {
      const ok = await fn();
      if (ok) setMsg({ kind: "ok", text: ok });
      items.reload();
    } catch (e) {
      setMsg({ kind: "error", text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {items.error && <Notice>{items.error}</Notice>}
      {list.length === 0 && !items.loading ? (
        <Empty>No fees for this term yet.</Empty>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Fee</th>
                <th>Charged to</th>
                <th>Class</th>
                <th className="num">Amount</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((i) => (
                <tr key={i.id}>
                  <td>{i.name}</td>
                  <td>{APPLIES[i.appliesTo]}</td>
                  <td>{i.classLevel?.name ?? "All classes"}</td>
                  <td className="num">{kes(i.amount)}</td>
                  <td>
                    {canLead && (
                      <button
                        className="link danger"
                        disabled={busy}
                        onClick={() => window.confirm(`Delete ${i.name}? Balances change straight away.`) && run(() => api(`/fees/items/${i.id}`, { method: "DELETE" }).then(() => undefined))}
                      >
                        Delete
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {canLead ? (
        <>
          <section className="panel" style={{ marginTop: 18 }}>
            <h3>Add a fee</h3>
            <div className="toolbar">
              <Field label="Name">
                <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Tuition" maxLength={80} />
              </Field>
              <Field label="Amount (KES)">
                <input inputMode="numeric" value={draft.amount} onChange={(e) => setDraft({ ...draft, amount: e.target.value.replace(/[^\d]/g, "") })} />
              </Field>
              <Field label="Class">
                <select value={draft.classLevelId} onChange={(e) => setDraft({ ...draft, classLevelId: e.target.value })}>
                  <option value="">All classes</option>
                  {levels.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Charged to">
                <select value={draft.appliesTo} onChange={(e) => setDraft({ ...draft, appliesTo: e.target.value as FeeApplies })}>
                  {(Object.keys(APPLIES) as FeeApplies[]).map((k) => (
                    <option key={k} value={k}>
                      {APPLIES[k]}
                    </option>
                  ))}
                </select>
              </Field>
              <button
                disabled={busy || !draft.name.trim() || !draft.amount}
                onClick={() =>
                  run(async () => {
                    await api("/fees/items", {
                      method: "POST",
                      body: JSON.stringify({ termId, name: draft.name, amount: Number(draft.amount), classLevelId: draft.classLevelId || null, appliesTo: draft.appliesTo }),
                    });
                    setDraft({ name: "", amount: "", classLevelId: "", appliesTo: "ALL" });
                  })
                }
              >
                Add fee
              </button>
            </div>
          </section>
          {list.length === 0 && terms.length > 1 && (
            <section className="panel" style={{ marginTop: 18 }}>
              <h3>Copy from another term</h3>
              <div className="toolbar">
                <Field label="Copy from">
                  <select value={from} onChange={(e) => setFrom(e.target.value)}>
                    <option value="">Choose a term</option>
                    {terms
                      .filter((t) => t.id !== termId)
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.label}
                        </option>
                      ))}
                  </select>
                </Field>
                <button
                  className="ghost"
                  disabled={busy || !from}
                  onClick={() => run(async () => `Copied ${plural((await api<{ copied: number }>("/fees/items/copy", { method: "POST", body: JSON.stringify({ fromTermId: from, toTermId: termId }) })).copied, "fee")}.`)}
                >
                  Copy fees
                </button>
              </div>
            </section>
          )}
        </>
      ) : (
        <p className="muted">Only the principal, deputy and school administrator can change the fee structure.</p>
      )}
    </>
  );
}
