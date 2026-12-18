import { Link } from "react-router-dom";
import { useFetch } from "../lib/hooks";

interface Step {
  id: string;
  title: string;
  detail: string;
  to: string;
  count: number;
  done: boolean;
}

/** Getting-started list for a new school. It disappears once every step has data behind it. */
export function Checklist() {
  const { data } = useFetch<{ steps: Step[]; complete: boolean }>("/dashboard/checklist");
  if (!data || data.complete) return null;
  const done = data.steps.filter((s) => s.done).length;
  const nextId = data.steps.find((s) => !s.done)?.id;
  return (
    <section className="panel checklist">
      <strong>
        Get your school started ({done} of {data.steps.length} done)
      </strong>
      <ol className="plain">
        {data.steps.map((s) => (
          <li key={s.id} className={s.done ? "step done" : s.id === nextId ? "step next" : "step"}>
            <span className="step-mark">{s.done ? "✓" : "○"}</span>
            <span>
              {s.done ? <span>{s.title}</span> : <Link to={s.to}>{s.title}</Link>}
              {!s.done && <span className="muted small"> · {s.detail}</span>}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
