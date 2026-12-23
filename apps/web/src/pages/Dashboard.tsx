import { Link } from "react-router-dom";
import { Checklist } from "../components/Checklist";
import { Empty, Notice, Tile, fmt, plural } from "../components/ui";
import { roleLabel, useAuth } from "../lib/auth";
import { useFetch } from "../lib/hooks";
import { kes } from "../lib/money";

interface Stat {
  label: string;
  learners: number;
  mean: number | null;
  passRate: number | null;
}
interface Performance {
  title: string;
  learners: number;
  mean: number | null;
  passRate: number | null;
  passMark: number;
  supportThreshold: number;
  needSupport: number;
  byClass: Stat[];
  byGender: Stat[];
  subjects: Stat[];
  distribution: { grade: string; count: number }[];
  trend: { label: string; mean: number | null; learners: number }[];
}
interface Marking {
  examId: string;
  exam: string;
  status: string;
  total: number;
  done: number;
  percent: number | null;
  behind: { subject: string; missing: number }[];
}
interface Todo {
  examId: string;
  exam: string;
  subject: string;
  stream: string;
  missing: number;
  total: number;
}
interface Registry {
  total: number;
  byClass: { label: string; learners: number; girls: number; boys: number }[];
  gaps: { guardianPhone: number; upi: number; dateOfBirth: number; gender: number };
  recent: { name: string; admissionNumber: string; stream: string }[];
}
interface FeeOverview {
  term: string;
  expected: number;
  collected: number;
  outstanding: number;
  owing: number;
  learners: number;
  collectionRate: number | null;
  lastSevenDays: { amount: number; payments: number };
  topOwing: { studentId: string; name: string; admissionNumber: string; className: string; balance: number; guardianPhone: string | null }[];
}
interface Overview {
  kind: "LEADERSHIP" | "ACADEMIC" | "HOD" | "TEACHER" | "REGISTRAR" | "BURSAR";
  school: string;
  department?: string | null;
  notifications: { id: string; message: string }[];
  counts?: { students: number; staff: number };
  workflow?: Record<string, number>;
  performance?: Performance | null;
  marking?: Marking[];
  todo?: Todo[];
  classes?: { id: string; subject: string; stream: string }[];
  reportsToReview?: { pending: number; latest: { id: string; title: string; author: string }[] };
  myReports?: Record<string, number>;
  registry?: Registry;
  fees?: FeeOverview | null;
}

const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
};
const pctText = (n: number | null | undefined) => (n === null || n === undefined ? "–" : `${fmt(n)}%`);
const STATUS_ORDER: [string, string][] = [
  ["DRAFT", "Draft"],
  ["OPEN", "Open"],
  ["MARKING", "Marking"],
  ["VALIDATED", "Validated"],
  ["PUBLISHED", "Published"],
  ["CLOSED", "Closed"],
];

/** Each role opens on the figures and tasks it acts on, drawn from live data. */
export function Dashboard() {
  const { user } = useAuth();
  const { data, error, loading } = useFetch<Overview>("/dashboard/overview");
  const canSetUp = user?.role === "SCHOOL_ADMIN" || user?.role === "PRINCIPAL";

  return (
    <>
      <header className="masthead">
        <div>
          <h2>
            {greeting()}, {user?.firstName}
          </h2>
          <p>
            {user?.school?.name}, {user ? roleLabel(user.role).toLowerCase() : ""}
            {data?.department ? `, ${data.department}` : ""}
          </p>
        </div>
        <div className="stamp">
          <strong>{new Date().toLocaleDateString("en-KE", { day: "numeric", month: "long", year: "numeric" })}</strong>
          {new Date().toLocaleDateString("en-KE", { weekday: "long" })}
        </div>
      </header>

      {canSetUp && <Checklist />}
      {error && <Notice>{error}</Notice>}
      {loading && !data && <p className="muted">Loading your dashboard...</p>}
      {data && <Body d={data} />}
    </>
  );
}

function Body({ d }: { d: Overview }) {
  const p = d.performance ?? null;
  const open = d.marking ?? [];
  const missing = open.reduce((a, m) => a + (m.total - m.done), 0);

  return (
    <>
      {(d.kind === "LEADERSHIP" || d.kind === "ACADEMIC") && d.counts && (
        <section className="tiles">
          <Tile value={d.counts.students.toLocaleString("en-KE")} label="Learners" />
          <Tile value={d.counts.staff} label="Staff" />
          <Tile value={pctText(p?.mean)} label="Mean, latest results" />
          <Tile value={pctText(p?.passRate)} label={`Pass rate (${p?.passMark ?? 50}% and above)`} />
          <Tile value={p?.needSupport ?? 0} label="Learners needing support" />
          <Tile value={missing} label="Marks still to enter" />
        </section>
      )}

      {d.kind === "HOD" && (
        <section className="tiles">
          <Tile value={pctText(p?.mean)} label="Mean, your subjects" />
          <Tile value={pctText(p?.passRate)} label="Pass rate" />
          <Tile value={missing} label="Marks still to enter" />
        </section>
      )}

      {d.kind === "TEACHER" && (
        <section className="tiles">
          <Tile value={d.classes?.length ?? 0} label="Classes and subjects you teach" />
          <Tile value={(d.todo ?? []).reduce((a, t) => a + t.missing, 0)} label="Marks for you to enter" />
          <Tile value={pctText(p?.mean)} label="Mean, your classes" />
          <Tile value={p?.needSupport ?? 0} label="Learners needing support" />
        </section>
      )}

      {d.kind === "REGISTRAR" && d.registry && (
        <section className="tiles">
          <Tile value={d.registry.total.toLocaleString("en-KE")} label="Learners" />
          <Tile value={d.registry.gaps.guardianPhone} label="Without a guardian phone" />
          <Tile value={d.registry.gaps.upi} label="Without a UPI" />
          <Tile value={d.registry.gaps.dateOfBirth} label="Without a date of birth" />
        </section>
      )}

      {d.kind === "BURSAR" && <FeesOverview f={d.fees ?? null} />}

      {d.kind === "TEACHER" && <TodoPanel todo={d.todo ?? []} classes={d.classes ?? []} />}
      {(d.kind === "LEADERSHIP" || d.kind === "ACADEMIC" || d.kind === "HOD") && <MarkingPanel marking={open} />}
      {d.workflow && <WorkflowPanel counts={d.workflow} />}

      {d.kind !== "REGISTRAR" && d.kind !== "BURSAR" && (p ? <PerformancePanel p={p} kind={d.kind} /> : <NoResults />)}
      {d.registry && <RegistryPanel r={d.registry} />}
      {d.reportsToReview && <ReviewPanel r={d.reportsToReview} />}
      {d.myReports && <MyReportsPanel counts={d.myReports} />}

      {d.notifications.length > 0 && (
        <section className="panel">
          <strong>Notifications</strong>
          <ul className="plain">
            {d.notifications.map((n) => (
              <li key={n.id}>{n.message}</li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function FeesOverview({ f }: { f: FeeOverview | null }) {
  if (!f) {
    return (
      <section className="panel">
        <strong>School fees</strong>
        <Empty>Fees are not set up yet. Add this term's fee structure under <Link to="/fees">School fees</Link>.</Empty>
      </section>
    );
  }
  const rate = f.collectionRate;
  return (
    <>
      <section className="tiles">
        <Tile value={kes(f.expected)} label={`Expected, ${f.term}`} />
        <Tile value={kes(f.collected)} label={rate === null ? "Collected" : `Collected (${fmt(rate)}%)`} />
        <Tile value={kes(f.outstanding)} label={`Outstanding, ${plural(f.owing, "learner")}`} />
        <Tile value={kes(f.lastSevenDays.amount)} label={`Received in the last 7 days (${plural(f.lastSevenDays.payments, "payment")})`} />
      </section>
      <section className="panel">
        <strong>Largest balances</strong>
        {f.topOwing.length === 0 ? (
          <Empty>{f.expected === 0 ? "No fees have been charged for this term yet." : "Nobody owes anything for this term."}</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Learner</th>
                  <th>Class</th>
                  <th>Guardian phone</th>
                  <th className="num">Balance</th>
                </tr>
              </thead>
              <tbody>
                {f.topOwing.map((r) => (
                  <tr key={r.studentId}>
                    <td>
                      {r.name}
                      <div className="muted small">{r.admissionNumber}</div>
                    </td>
                    <td>{r.className}</td>
                    <td>{r.guardianPhone ?? "–"}</td>
                    <td className="num">{kes(r.balance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="small muted">
          <Link to="/fees">Open school fees</Link> to record a payment or see every balance.
        </p>
      </section>
    </>
  );
}

function NoResults() {
  return (
    <section className="panel">
      <strong>Results</strong>
      <Empty>Nothing has been published yet. When an exam is published, the performance of your classes appears here.</Empty>
    </section>
  );
}

function Bars({ rows, max = 100, unit = "%" }: { rows: Stat[]; max?: number; unit?: string }) {
  return (
    <div className="dash-bars">
      {rows.map((r) => (
        <div key={r.label} className="dash-bar-row">
          <span className="dash-bar-label" title={r.label}>
            {r.label}
          </span>
          <div className="dash-track">
            <div className="dash-fill" style={{ width: `${Math.min(100, ((r.mean ?? 0) / max) * 100)}%` }} />
          </div>
          <span className="dash-bar-val">
            {r.mean === null ? "–" : `${fmt(r.mean)}${unit}`}
            <span className="muted small"> · {r.learners} learners{r.passRate !== null ? ` · ${fmt(r.passRate, 0)}% pass` : ""}</span>
          </span>
        </div>
      ))}
    </div>
  );
}

function PerformancePanel({ p, kind }: { p: Performance; kind: Overview["kind"] }) {
  const trendMax = Math.max(100, ...p.trend.map((t) => t.mean ?? 0));
  const distMax = Math.max(1, ...p.distribution.map((x) => x.count));
  const best = p.subjects.filter((s) => s.mean !== null).slice(0, 3);
  const weakest = [...p.subjects.filter((s) => s.mean !== null)].reverse().slice(0, 3);
  const showGender = kind !== "HOD" && p.byGender.length > 0;

  return (
    <>
      <h3>Latest results · {p.title}</h3>
      <div className="dash-grid">
        {p.byClass.length > 0 && (
          <section className="panel">
            <strong>By class</strong>
            <Bars rows={p.byClass} />
          </section>
        )}
        {p.subjects.length > 0 && (
          <section className="panel">
            <strong>{kind === "TEACHER" || kind === "HOD" ? "Your subjects" : "By learning area"}</strong>
            <Bars rows={p.subjects} />
            {best.length > 0 && weakest.length > 0 && p.subjects.length >= 4 && (
              <p className="small muted" style={{ margin: 0 }}>
                Strongest: {best.map((s) => s.label).join(", ")}. Needs attention: {weakest.map((s) => s.label).join(", ")}.
              </p>
            )}
          </section>
        )}
        {showGender && (
          <section className="panel">
            <strong>Girls and boys</strong>
            <Bars rows={p.byGender} />
          </section>
        )}
        {p.distribution.length > 0 && (
          <section className="panel">
            <strong>Overall grades</strong>
            <div className="dash-bars">
              {p.distribution.map((g) => (
                <div key={g.grade} className="dash-bar-row">
                  <span className="dash-bar-label">{g.grade}</span>
                  <div className="dash-track">
                    <div className="dash-fill accent" style={{ width: `${(g.count / distMax) * 100}%` }} />
                  </div>
                  <span className="dash-bar-val">{g.count}</span>
                </div>
              ))}
            </div>
          </section>
        )}
        {p.trend.length > 1 && (
          <section className="panel">
            <strong>Trend over recent exams</strong>
            <div className="trend">
              {p.trend.map((t) => (
                <div key={t.label} className="trend-col" title={`${t.label}: ${t.mean === null ? "no marks" : fmt(t.mean) + "%"}`}>
                  <span className="small">{t.mean === null ? "–" : fmt(t.mean, 0)}</span>
                  <div className="trend-bar" style={{ height: `${((t.mean ?? 0) / trendMax) * 100}px` }} />
                  <span className="trend-label">{t.label.split(" · ")[0]}</span>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
      <p className="small muted">
        {p.needSupport > 0 ? (
          <>
            {plural(p.needSupport, "learner")} averaged below {p.supportThreshold}%. <Link to="/insights">See who needs support</Link>.{" "}
          </>
        ) : null}
        <Link to="/class-analysis">Open the full class analysis</Link>.
      </p>
    </>
  );
}

function MarkingPanel({ marking }: { marking: Marking[] }) {
  if (marking.length === 0) return null;
  return (
    <section className="panel">
      <strong>Marking in progress</strong>
      {marking.map((m) => (
        <div key={m.examId}>
          <div className="dash-bar-row">
            <span className="dash-bar-label" title={m.exam}>
              {m.exam}
            </span>
            <div className="dash-track">
              <div className="dash-fill accent" style={{ width: `${m.percent ?? 0}%` }} />
            </div>
            <span className="dash-bar-val">
              {m.percent ?? 0}% <span className="muted small">· {m.total - m.done} to enter</span>
            </span>
          </div>
          {m.behind.length > 0 && (
            <p className="small muted" style={{ margin: "0 0 8px" }}>
              Furthest behind: {m.behind.map((b) => `${b.subject} (${b.missing})`).join(", ")}
            </p>
          )}
        </div>
      ))}
    </section>
  );
}

function TodoPanel({ todo, classes }: { todo: Todo[]; classes: { id: string; subject: string; stream: string }[] }) {
  if (classes.length === 0) {
    return (
      <section className="panel">
        <strong>Your classes</strong>
        <Empty>You have not been given any classes yet. Ask your school administrator to assign them.</Empty>
      </section>
    );
  }
  const outstanding = todo.filter((t) => t.missing > 0);
  return (
    <section className="panel">
      <strong>Marks to enter</strong>
      {todo.length === 0 ? (
        <p className="muted small">No exam is open for marks right now.</p>
      ) : outstanding.length === 0 ? (
        <p className="muted small">You have entered everything for the open exams.</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Exam</th>
                <th>Class</th>
                <th>Subject</th>
                <th className="num">Still to enter</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {outstanding.map((t) => (
                <tr key={`${t.examId}${t.stream}${t.subject}`}>
                  <td>{t.exam}</td>
                  <td>{t.stream}</td>
                  <td>{t.subject}</td>
                  <td className="num">
                    {t.missing} of {t.total}
                  </td>
                  <td>
                    <Link to="/marks">Enter marks</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="small muted" style={{ margin: 0 }}>
        You teach: {classes.map((c) => `${c.subject}, ${c.stream}`).join(" · ")}
      </p>
    </section>
  );
}

function WorkflowPanel({ counts }: { counts: Record<string, number> }) {
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  if (total === 0) return null;
  return (
    <section className="panel">
      <strong>Examinations</strong>
      <div className="chip-row">
        {STATUS_ORDER.filter(([k]) => counts[k]).map(([k, label]) => (
          <span key={k} className="chip">
            {label}: {counts[k]}
          </span>
        ))}
      </div>
      {(counts.VALIDATED ?? 0) > 0 && (
        <p className="small muted" style={{ margin: 0 }}>
          {counts.VALIDATED === 1 ? "1 exam is" : `${counts.VALIDATED} exams are`} validated and waiting to be published. <Link to="/exams">Open examinations</Link>.
        </p>
      )}
    </section>
  );
}

function ReviewPanel({ r }: { r: NonNullable<Overview["reportsToReview"]> }) {
  return (
    <section className="panel">
      <strong>Reports to review ({r.pending})</strong>
      {r.pending === 0 ? (
        <p className="muted small">Nothing is waiting for you.</p>
      ) : (
        <>
          <ul className="plain">
            {r.latest.map((x) => (
              <li key={x.id}>
                {x.title} <span className="muted small">· {x.author}</span>
              </li>
            ))}
          </ul>
          <Link to="/reports">Review reports</Link>
        </>
      )}
    </section>
  );
}

function MyReportsPanel({ counts }: { counts: Record<string, number> }) {
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  return (
    <section className="panel">
      <strong>Your reports to the principal</strong>
      {total === 0 ? (
        <p className="muted small">
          You have not written a report yet. <Link to="/reports">Write one</Link>.
        </p>
      ) : (
        <>
          <div className="chip-row">
            {Object.entries(counts).map(([k, n]) => (
              <span className="chip" key={k}>
                {k.charAt(0) + k.slice(1).toLowerCase()}: {n}
              </span>
            ))}
          </div>
          {(counts.RETURNED ?? 0) > 0 && (
            <p className="small muted" style={{ margin: 0 }}>
              {counts.RETURNED} report(s) were returned with comments. <Link to="/reports">Open them</Link>.
            </p>
          )}
        </>
      )}
    </section>
  );
}

function RegistryPanel({ r }: { r: Registry }) {
  const gaps: [string, number][] = [
    ["a guardian phone number", r.gaps.guardianPhone],
    ["a UPI", r.gaps.upi],
    ["a date of birth", r.gaps.dateOfBirth],
    ["gender", r.gaps.gender],
  ];
  return (
    <div className="dash-grid">
      <section className="panel">
        <strong>Learners by class</strong>
        {r.byClass.length === 0 ? (
          <Empty>No learners yet. <Link to="/students">Add or import learners</Link>.</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Class</th>
                  <th className="num">Girls</th>
                  <th className="num">Boys</th>
                  <th className="num">Total</th>
                </tr>
              </thead>
              <tbody>
                {r.byClass.map((c) => (
                  <tr key={c.label}>
                    <td>{c.label}</td>
                    <td className="num">{c.girls}</td>
                    <td className="num">{c.boys}</td>
                    <td className="num">{c.learners}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className="panel">
        <strong>Records to complete</strong>
        {gaps.every(([, n]) => n === 0) ? (
          <p className="muted small">Every learner record is complete.</p>
        ) : (
          <ul className="plain">
            {gaps
              .filter(([, n]) => n > 0)
              .map(([label, n]) => (
                <li key={label}>
                  {plural(n, "learner")} without {label}
                </li>
              ))}
          </ul>
        )}
        {r.recent.length > 0 && (
          <>
            <strong className="small">Added recently</strong>
            <ul className="plain small">
              {r.recent.map((s) => (
                <li key={s.admissionNumber}>
                  {s.name} <span className="muted">· {s.admissionNumber} · {s.stream}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}
