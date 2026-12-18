import { Checklist } from "../components/Checklist";
import { Notice, Tile } from "../components/ui";
import { useAuth } from "../lib/auth";
import { useFetch } from "../lib/hooks";

interface DashboardData {
  students: number;
  teachers: number;
  openExams: number;
  pendingReports: number;
  missingMarks: number;
  notifications: { id: string; message: string }[];
}

export function Dashboard() {
  const { user } = useAuth();
  const { data, error } = useFetch<DashboardData>("/dashboard");
  const canSetUp = user?.role === "SCHOOL_ADMIN" || user?.role === "PRINCIPAL";
  return (
    <>
      <h2>{user?.school?.name ?? "Overview"}</h2>
      {canSetUp && <Checklist />}
      {error && <Notice>{error}</Notice>}
      {data && (
        <>
          <section className="tiles">
            <Tile value={data.students} label="Students" />
            <Tile value={data.teachers} label="Teachers" />
            <Tile value={data.openExams} label="Exams in progress" />
            <Tile value={data.missingMarks} label="Marks still missing" />
            <Tile value={data.pendingReports} label="Reports awaiting review" />
          </section>
          {data.notifications.length > 0 && (
            <section>
              <h3>Notifications</h3>
              <ul>
                {data.notifications.map((n) => (
                  <li key={n.id}>{n.message}</li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </>
  );
}
