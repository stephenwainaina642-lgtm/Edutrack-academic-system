import { Empty, Notice } from "../components/ui";
import { useFetch } from "../lib/hooks";

interface ModuleLine {
  id: string;
  label: string;
  description: string;
}
interface PlanData {
  plan: { id: string; label: string; audience: "SCHOOL" | "TEACHER"; tagline: string } | null;
  customised: boolean;
  audience: "SCHOOL" | "TEACHER";
  included: ModuleLine[];
  locked: ModuleLine[];
}

const ALWAYS = ["Learners and classes", "Examinations and marks entry", "Results and rankings", "Staff and setup"];

/** Read-only: what this school or workspace has and what it would gain by upgrading. */
export function Plan() {
  const { data, error, loading } = useFetch<PlanData>("/plan");
  if (loading) return <p className="muted">Loading...</p>;
  if (error) return <Notice>{error}</Notice>;
  if (!data) return <Empty>Your plan could not be loaded.</Empty>;

  return (
    <>
      <div className="page-head">
        <h2>Your plan</h2>
        <span className="badge">{data.plan ? data.plan.label : "Full access"}</span>
      </div>
      <div className="panel">
        <strong>{data.plan ? `${data.plan.label} plan` : "Every module is on"}</strong>
        <p className="muted">
          {data.plan ? data.plan.tagline : "Your account has no fixed plan, so everything EduTrack offers is switched on."}
        </p>
        {data.customised && (
          <p className="muted small">EduTrack has adjusted some modules for you, so this list can differ from the standard {data.plan?.label} plan.</p>
        )}
        <p className="muted small">Always included: {ALWAYS.join(", ")}.</p>
      </div>

      <div className="panel">
        <strong>Included ({data.included.length})</strong>
        {data.included.length === 0 ? (
          <p className="muted small">No optional modules are switched on.</p>
        ) : (
          <ul className="plain plan-list">
            {data.included.map((m) => (
              <li key={m.id}>
                <span className="strong">{m.label}</span>
                <span className="muted small block">{m.description}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {data.locked.length > 0 && (
        <div className="panel">
          <strong>Not in your plan ({data.locked.length})</strong>
          <p className="muted small">
            To add any of these, contact EduTrack. {data.audience === "TEACHER" ? "You will keep all your learners and marks." : "Nothing you have entered is affected."}
          </p>
          <ul className="plain plan-list">
            {data.locked.map((m) => (
              <li key={m.id} style={{ opacity: 0.75 }}>
                <span className="strong">{m.label}</span>
                <span className="muted small block">{m.description}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
