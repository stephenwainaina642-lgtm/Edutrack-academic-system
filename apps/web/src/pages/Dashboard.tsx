import { Notice, Tile } from "../components/ui";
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
  const { data, error } = useFetch<DashboardData>("/dashboard");
  return (
    <>
      <h2>Overview</h2>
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
