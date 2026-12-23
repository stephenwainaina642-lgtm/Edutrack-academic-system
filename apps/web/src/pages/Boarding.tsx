import { useMemo, useState } from "react";
import { Empty, Field, Notice, Tabs, Tile, genderLabel, plural } from "../components/ui";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { errorMessage, useFetch } from "../lib/hooks";
import { LEADERSHIP, allowed } from "../lib/permissions";
import type { Boarder, BoardingLearner, BoardingSummary, DormGender, Dormitory, Exeat, ExeatStatus } from "../lib/types";

type Tab = "overview" | "dorms" | "boarders" | "exeats";
type Msg = { kind: "ok" | "error"; text: string } | null;

const DORM_TYPE: Record<DormGender, string> = { BOYS: "Boys", GIRLS: "Girls", MIXED: "Mixed" };
const STATUS: Record<ExeatStatus, string> = {
  PENDING: "Waiting for approval",
  APPROVED: "Approved",
  REJECTED: "Declined",
  OUT: "Out of school",
  RETURNED: "Returned",
  CANCELLED: "Cancelled",
};
const nameOf = (s: BoardingLearner) => `${s.firstName} ${s.lastName}`;
const classOf = (s: BoardingLearner) => `${s.stream.classLevel.name} ${s.stream.name}`;
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-KE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Nairobi" });

export function Boarding() {
  const { user } = useAuth();
  const canLead = allowed(user?.role, LEADERSHIP);
  const [tab, setTab] = useState<Tab>("overview");
  return (
    <>
      <h2>Boarding</h2>
      <p className="muted">Dormitories and beds, who sleeps where, and learners who have leave to go home.</p>
      <Tabs
        tabs={[
          { id: "overview", label: "Overview" },
          { id: "dorms", label: "Dormitories" },
          { id: "boarders", label: "Boarders" },
          { id: "exeats", label: "Exeats" },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === "overview" && <Overview />}
      {tab === "dorms" && <Dorms canLead={canLead} />}
      {tab === "boarders" && <Boarders />}
      {tab === "exeats" && <Exeats canLead={canLead} />}
    </>
  );
}

// ---- Overview ----------------------------------------------------------------------------------------

function Overview() {
  const s = useFetch<BoardingSummary>("/boarding/summary");
  const d = s.data;
  if (s.error) return <Notice>{s.error}</Notice>;
  if (!d) return <p className="muted">Loading...</p>;
  if (d.boarders === 0 && d.dormitories.length === 0) {
    return <Empty>No boarders yet. Mark learners as Boarding on the Learners page, then add dormitories here.</Empty>;
  }
  const overdue = d.out.filter((o) => o.overdue);
  return (
    <>
      <div className="tiles">
        <Tile value={d.boarders} label="Boarders" />
        <Tile value={d.unplaced} label="Without a bed" />
        <Tile value={`${d.placed} of ${d.beds}`} label="Beds in use" />
        <Tile value={d.out.length} label={overdue.length > 0 ? `Out of school (${overdue.length} late)` : "Out of school"} />
      </div>
      {d.pendingExeats > 0 && <Notice kind="info">{plural(d.pendingExeats, "exeat request")} waiting for approval.</Notice>}
      <div className="dash-grid">
        <section className="panel">
          <h3>Dormitories</h3>
          {d.dormitories.length === 0 ? (
            <Empty>No dormitories yet.</Empty>
          ) : (
            <div className="progress-list">
              {d.dormitories.map((x) => (
                <div key={x.id} className="progress-row">
                  <span className="progress-name">
                    {x.name} <span className="muted small">{DORM_TYPE[x.gender]}</span>
                  </span>
                  <div className="progress">
                    <span style={{ width: `${Math.min(100, Math.round((x.occupied / x.capacity) * 100))}%` }} />
                  </div>
                  <span className="muted small">
                    {x.occupied} of {x.capacity}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
        <section className="panel">
          <h3>Out of school now</h3>
          {d.out.length === 0 ? (
            <Empty>Every boarder is in school.</Empty>
          ) : (
            <ul className="attention">
              {d.out.map((o) => (
                <li key={o.id}>
                  <strong>{nameOf(o.student)}</strong> ({classOf(o.student)}) is due back {when(o.returnBy)}.{o.overdue && <strong className="late"> Late.</strong>}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}

// ---- Dormitories -----------------------------------------------------------------------------------------

function Dorms({ canLead }: { canLead: boolean }) {
  const list = useFetch<{ dormitories: Dormitory[] }>("/boarding/dormitories");
  const [draft, setDraft] = useState({ name: "", gender: "BOYS" as DormGender, capacity: "" });
  const [open, setOpen] = useState<string | null>(null);
  const occupants = useFetch<{ occupants: { placementId: string; bed: string | null; student: BoardingLearner }[] }>(open ? `/boarding/dormitories/${open}/occupants` : null);
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      list.reload();
    } catch (e) {
      setMsg({ kind: "error", text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }
  const dorms = list.data?.dormitories ?? [];

  return (
    <>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {list.error && <Notice>{list.error}</Notice>}
      {dorms.length === 0 && !list.loading ? (
        <Empty>No dormitories yet.</Empty>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Dormitory</th>
                <th>For</th>
                <th className="num">Beds</th>
                <th className="num">In use</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {dorms.map((d) => (
                <tr key={d.id} className={d.active ? "" : "row-error"}>
                  <td>
                    <button className="link" onClick={() => setOpen(open === d.id ? null : d.id)}>
                      {d.name}
                    </button>
                    {!d.active && <span className="muted small"> closed</span>}
                  </td>
                  <td>{DORM_TYPE[d.gender]}</td>
                  <td className="num">{d.capacity}</td>
                  <td className="num">{d.occupied}</td>
                  <td>
                    {canLead && (
                      <button className="link" disabled={busy} onClick={() => run(() => api(`/boarding/dormitories/${d.id}`, { method: "PATCH", body: JSON.stringify({ active: !d.active }) }))}>
                        {d.active ? "Close" : "Reopen"}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open && (
        <section className="panel" style={{ marginTop: 14 }}>
          <h3>Who sleeps here</h3>
          {occupants.loading ? (
            <p className="muted">Loading...</p>
          ) : (occupants.data?.occupants ?? []).length === 0 ? (
            <Empty>Nobody yet.</Empty>
          ) : (
            <ul className="activity">
              {occupants.data!.occupants.map((o) => (
                <li key={o.placementId}>
                  {nameOf(o.student)} <span className="muted small">{classOf(o.student)}{o.bed ? ` · bed ${o.bed}` : ""}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      {canLead && (
        <section className="panel" style={{ marginTop: 18 }}>
          <h3>Add a dormitory</h3>
          <div className="toolbar">
            <Field label="Name">
              <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Kilimanjaro" maxLength={60} />
            </Field>
            <Field label="For">
              <select value={draft.gender} onChange={(e) => setDraft({ ...draft, gender: e.target.value as DormGender })}>
                {(Object.keys(DORM_TYPE) as DormGender[]).map((g) => (
                  <option key={g} value={g}>
                    {DORM_TYPE[g]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Beds">
              <input inputMode="numeric" value={draft.capacity} onChange={(e) => setDraft({ ...draft, capacity: e.target.value.replace(/[^\d]/g, "") })} />
            </Field>
            <button
              disabled={busy || !draft.name.trim() || !draft.capacity || Number(draft.capacity) < 1}
              onClick={() =>
                run(async () => {
                  await api("/boarding/dormitories", { method: "POST", body: JSON.stringify({ name: draft.name, gender: draft.gender, capacity: Number(draft.capacity) }) });
                  setDraft({ name: "", gender: draft.gender, capacity: "" });
                })
              }
            >
              Add dormitory
            </button>
          </div>
        </section>
      )}
    </>
  );
}

// ---- Boarders ----------------------------------------------------------------------------------------------

function Boarders() {
  const boarders = useFetch<{ boarders: Boarder[] }>("/boarding/boarders");
  const dorms = useFetch<{ dormitories: Dormitory[] }>("/boarding/dormitories");
  const [needsBed, setNeedsBed] = useState(true);
  const [q, setQ] = useState("");
  const [pick, setPick] = useState<Record<string, string>>({});
  const [bed, setBed] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);

  const rows = (boarders.data?.boarders ?? []).filter(
    (b) => (!needsBed || !b.placement) && (!q || `${nameOf(b)} ${b.admissionNumber}`.toLowerCase().includes(q.toLowerCase())),
  );
  const open = (dorms.data?.dormitories ?? []).filter((d) => d.active);

  async function run(fn: () => Promise<unknown>, ok?: string) {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      if (ok) setMsg({ kind: "ok", text: ok });
      boarders.reload();
      dorms.reload();
    } catch (e) {
      setMsg({ kind: "error", text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="toolbar">
        <Field label="Search">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or admission no" />
        </Field>
        <label className="check">
          <input type="checkbox" checked={needsBed} onChange={(e) => setNeedsBed(e.target.checked)} /> Only boarders without a bed
        </label>
      </div>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {boarders.error && <Notice>{boarders.error}</Notice>}
      {boarders.data && rows.length === 0 && (
        <Empty>{(boarders.data.boarders.length === 0 ? "No learners are marked as boarders. Set Residence to Boarding on the Learners page." : needsBed ? "Every boarder has a bed." : "No boarders match.")}</Empty>
      )}
      {rows.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Adm no</th>
                <th>Learner</th>
                <th>Class</th>
                <th>Sleeps in</th>
                <th>Place or move</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((b) => (
                <tr key={b.id}>
                  <td>{b.admissionNumber}</td>
                  <td>
                    {nameOf(b)} <span className="muted small">{genderLabel(b.gender)}</span>
                  </td>
                  <td>{classOf(b)}</td>
                  <td>{b.placement ? `${b.placement.dormitory.name}${b.placement.bed ? `, bed ${b.placement.bed}` : ""}` : <span className="muted">No bed</span>}</td>
                  <td>
                    <div className="row">
                      <select value={pick[b.id] ?? ""} onChange={(e) => setPick({ ...pick, [b.id]: e.target.value })} aria-label={`Dormitory for ${nameOf(b)}`}>
                        <option value="">Choose dormitory</option>
                        {open.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name} ({d.occupied}/{d.capacity})
                          </option>
                        ))}
                      </select>
                      <input style={{ width: 70 }} placeholder="Bed" value={bed[b.id] ?? ""} onChange={(e) => setBed({ ...bed, [b.id]: e.target.value })} maxLength={20} aria-label="Bed" />
                      <button
                        disabled={busy || !pick[b.id]}
                        onClick={() =>
                          run(
                            () => api("/boarding/placements", { method: "POST", body: JSON.stringify({ studentId: b.id, dormitoryId: pick[b.id], bed: bed[b.id] || undefined }) }),
                            `${nameOf(b)} placed.`,
                          )
                        }
                      >
                        {b.placement ? "Move" : "Place"}
                      </button>
                      {b.placement && (
                        <button className="link danger" disabled={busy} onClick={() => run(() => api(`/boarding/placements/${b.id}/vacate`, { method: "POST" }), `${nameOf(b)} no longer has a bed.`)}>
                          Free bed
                        </button>
                      )}
                    </div>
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

// ---- Exeats --------------------------------------------------------------------------------------------------

function Exeats({ canLead }: { canLead: boolean }) {
  const [status, setStatus] = useState<"" | ExeatStatus>("");
  const list = useFetch<{ exeats: Exeat[] }>(`/boarding/exeats${status ? `?status=${status}` : ""}`);
  const boarders = useFetch<{ boarders: Boarder[] }>("/boarding/boarders");
  const [form, setForm] = useState({ studentId: "", reason: "", leaveAt: "", returnBy: "" });
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const options = useMemo(() => boarders.data?.boarders ?? [], [boarders.data]);

  async function run(fn: () => Promise<unknown>, ok?: string) {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      if (ok) setMsg({ kind: "ok", text: ok });
      list.reload();
    } catch (e) {
      setMsg({ kind: "error", text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }
  const act = (id: string, action: string, ok: string) => run(() => api(`/boarding/exeats/${id}/action`, { method: "POST", body: JSON.stringify({ action }) }), ok);

  return (
    <>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <section className="panel">
        <h3>New exeat request</h3>
        <div className="form-grid">
          <Field label="Learner">
            <select value={form.studentId} onChange={(e) => setForm({ ...form, studentId: e.target.value })}>
              <option value="">Choose a boarder</option>
              {options.map((b) => (
                <option key={b.id} value={b.id}>
                  {nameOf(b)} ({classOf(b)})
                </option>
              ))}
            </select>
          </Field>
          <Field label="Leaves">
            <input type="datetime-local" value={form.leaveAt} onChange={(e) => setForm({ ...form, leaveAt: e.target.value })} />
          </Field>
          <Field label="Back by">
            <input type="datetime-local" value={form.returnBy} onChange={(e) => setForm({ ...form, returnBy: e.target.value })} />
          </Field>
          <Field label="Reason">
            <input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} maxLength={300} placeholder="Family event" />
          </Field>
        </div>
        <div className="row">
        <button
          disabled={busy || !form.studentId || !form.leaveAt || !form.returnBy || form.reason.trim().length < 3}
          onClick={() =>
            run(
              async () => {
                await api("/boarding/exeats", {
                  method: "POST",
                  body: JSON.stringify({ studentId: form.studentId, reason: form.reason, leaveAt: new Date(form.leaveAt).toISOString(), returnBy: new Date(form.returnBy).toISOString() }),
                });
                setForm({ studentId: "", reason: "", leaveAt: "", returnBy: "" });
              },
              "Request recorded.",
            )
          }
        >
          Submit request
        </button>
        </div>
      </section>

      <div className="toolbar" style={{ marginTop: 18 }}>
        <Field label="Show">
          <select value={status} onChange={(e) => setStatus(e.target.value as "" | ExeatStatus)}>
            <option value="">All requests</option>
            {(Object.keys(STATUS) as ExeatStatus[]).map((s) => (
              <option key={s} value={s}>
                {STATUS[s]}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {list.error && <Notice>{list.error}</Notice>}
      {list.data && list.data.exeats.length === 0 && <Empty>No exeat requests.</Empty>}
      {(list.data?.exeats ?? []).length > 0 && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Learner</th>
                <th>Leaves</th>
                <th>Back by</th>
                <th>Reason</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.data!.exeats.map((e) => (
                <tr key={e.id} className={e.overdue ? "row-error" : ""}>
                  <td>
                    {nameOf(e.student)}
                    <div className="muted small">{classOf(e.student)}</div>
                  </td>
                  <td>{when(e.leaveAt)}</td>
                  <td>{when(e.returnBy)}</td>
                  <td>{e.reason}</td>
                  <td>
                    {STATUS[e.status]}
                    {e.overdue && <strong className="late"> Late</strong>}
                    {e.approvedBy && <div className="muted small">{e.approvedBy}</div>}
                  </td>
                  <td>
                    <div className="row">
                      {e.status === "PENDING" && canLead && (
                        <>
                          <button disabled={busy} onClick={() => act(e.id, "approve", "Approved.")}>
                            Approve
                          </button>
                          <button className="ghost" disabled={busy} onClick={() => act(e.id, "reject", "Declined.")}>
                            Decline
                          </button>
                        </>
                      )}
                      {e.status === "APPROVED" && (
                        <button disabled={busy} onClick={() => act(e.id, "out", `${nameOf(e.student)} marked as out.`)}>
                          Mark as left
                        </button>
                      )}
                      {e.status === "OUT" && (
                        <button disabled={busy} onClick={() => act(e.id, "returned", `${nameOf(e.student)} is back.`)}>
                          Mark as returned
                        </button>
                      )}
                      {(e.status === "PENDING" || e.status === "APPROVED") && (
                        <button className="link danger" disabled={busy} onClick={() => act(e.id, "cancel", "Cancelled.")}>
                          Cancel
                        </button>
                      )}
                    </div>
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
