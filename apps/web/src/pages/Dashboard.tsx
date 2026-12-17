import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";

interface DashboardData {
  students: number;
  teachers: number;
  openExams: number;
  pendingReports: number;
  missingMarks: number;
  notifications: { id: string; message: string }[];
}

export function Dashboard() {
  const { user, logout } = useAuth();
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<DashboardData>("/dashboard")
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load dashboard"));
  }, []);

  const tiles = data
    ? [
        { label: "Students", value: data.students },
        { label: "Teachers", value: data.teachers },
        { label: "Exams in progress", value: data.openExams },
        { label: "Marks still missing", value: data.missingMarks },
        { label: "Reports awaiting review", value: data.pendingReports },
      ]
    : [];

  return (
    <div className="shell">
      <header>
        <strong>EduTrack</strong>
        <span className="spacer" />
        <span className="muted">
          {user?.firstName} {user?.lastName} · {user?.role.replace("_", " ").toLowerCase()}
        </span>
        <button className="ghost" onClick={logout}>
          Sign out
        </button>
      </header>
      <main className="content">
        <h2>Overview</h2>
        {error && <p className="error">{error}</p>}
        <section className="tiles">
          {tiles.map((t) => (
            <div className="tile" key={t.label}>
              <div className="tile-value">{t.value}</div>
              <div className="muted">{t.label}</div>
            </div>
          ))}
        </section>
        {data && data.notifications.length > 0 && (
          <section>
            <h3>Notifications</h3>
            <ul>
              {data.notifications.map((n) => (
                <li key={n.id}>{n.message}</li>
              ))}
            </ul>
          </section>
        )}
      </main>
    </div>
  );
}
