import { useState } from "react";
import { Empty, Notice, Tile } from "../components/ui";
import { api } from "../lib/api";
import { errorMessage, useFetch } from "../lib/hooks";
import type { StudentListItem } from "../lib/types";

interface PlanRow {
  from: string;
  to: string | null;
  learners: number;
  repeating: number;
  createsStream: boolean;
}
interface Plan {
  preview: boolean;
  plan: PlanRow[];
  totals: { promoted: number; graduating: number; repeating: number };
}

export function Promotion() {
  const students = useFetch<{ students: StudentListItem[] }>("/students");
  const [repeat, setRepeat] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState("");
  const [plan, setPlan] = useState<Plan | null>(null);
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Plan | null>(null);
  const [error, setError] = useState<string | null>(null);

  const list = (students.data?.students ?? []).filter((s) => !filter || `${s.firstName} ${s.lastName} ${s.admissionNumber}`.toLowerCase().includes(filter.toLowerCase()));

  function toggle(id: string) {
    setRepeat((r) => {
      const n = new Set(r);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
    setPlan(null);
    setConfirm("");
  }

  async function run(preview: boolean) {
    setBusy(true);
    setError(null);
    try {
      const res = await api<Plan>("/setup/promotion", { method: "POST", body: JSON.stringify({ preview, repeatStudentIds: [...repeat] }) });
      if (preview) setPlan(res);
      else {
        setDone(res);
        setPlan(null);
        students.reload();
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <>
        <h2>Year-end promotion</h2>
        <Notice kind="ok">
          Promotion complete: {done.totals.promoted} promoted, {done.totals.graduating} graduated and {done.totals.repeating} repeating. Past results are kept.
        </Notice>
      </>
    );
  }

  return (
    <>
      <h2>Year-end promotion</h2>
      <p className="muted">
        Moves every active learner up one class and keeps the stream (Grade 4 A becomes Grade 5 A, created if it is missing). Learners in the last class
        graduate and are made inactive; their results stay on record. Tick anyone who is repeating first.
      </p>
      <Notice kind="info">Run this once, after the final results of the year are published and report forms are printed. It cannot be undone automatically.</Notice>
      {error && <Notice>{error}</Notice>}

      <section className="panel">
        <h3>Learners repeating the class ({repeat.size})</h3>
        <input placeholder="Search by name or admission number" value={filter} onChange={(e) => setFilter(e.target.value)} />
        {students.loading ? (
          <p className="muted">Loading...</p>
        ) : list.length === 0 ? (
          <Empty>No learners found.</Empty>
        ) : (
          <div className="table-wrap" style={{ maxHeight: 280, overflow: "auto" }}>
            <table>
              <tbody>
                {list.map((s) => (
                  <tr key={s.id}>
                    <td style={{ width: 36 }}>
                      <input type="checkbox" checked={repeat.has(s.id)} onChange={() => toggle(s.id)} aria-label={`${s.firstName} ${s.lastName} repeats`} />
                    </td>
                    <td>
                      {s.firstName} {s.lastName}
                      <span className="muted small"> · {s.admissionNumber}</span>
                    </td>
                    <td className="muted small">{`${s.stream.classLevel.name} ${s.stream.name}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="toolbar">
        <button onClick={() => run(true)} disabled={busy}>
          {busy && !plan ? "Working..." : "Preview promotion"}
        </button>
      </div>

      {plan && (
        <>
          <section className="tiles">
            <Tile value={plan.totals.promoted} label="Will be promoted" />
            <Tile value={plan.totals.graduating} label="Will graduate" />
            <Tile value={plan.totals.repeating} label="Repeating" />
          </section>
          {plan.plan.length === 0 ? (
            <Empty>No active learners to promote.</Empty>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>From</th>
                    <th>To</th>
                    <th className="num">Learners</th>
                    <th className="num">Repeating</th>
                  </tr>
                </thead>
                <tbody>
                  {plan.plan.map((p) => (
                    <tr key={p.from}>
                      <td>{p.from}</td>
                      <td>
                        {p.to ?? <strong>Graduates</strong>}
                        {p.createsStream && <span className="badge-soft">new class</span>}
                      </td>
                      <td className="num">{p.learners}</td>
                      <td className="num">{p.repeating}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <section className="panel">
            <h3>Confirm</h3>
            <p className="muted small">Type PROMOTE to apply this plan.</p>
            <div className="toolbar">
              <input value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="PROMOTE" style={{ maxWidth: 160 }} />
              <button onClick={() => run(false)} disabled={busy || confirm.trim() !== "PROMOTE" || plan.plan.length === 0}>
                {busy ? "Promoting..." : "Promote learners"}
              </button>
            </div>
          </section>
        </>
      )}
    </>
  );
}
