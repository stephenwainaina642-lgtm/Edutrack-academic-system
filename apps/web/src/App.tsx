import { Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { useAuth } from "./lib/auth";
import { Dashboard } from "./pages/Dashboard";
import { Exams } from "./pages/Exams";
import { Insights } from "./pages/Insights";
import { Login } from "./pages/Login";
import { Marks } from "./pages/Marks";
import { Reports } from "./pages/Reports";
import { Results } from "./pages/Results";
import { Setup } from "./pages/Setup";
import { Students } from "./pages/Students";
import { TermReports } from "./pages/TermReports";

export function App() {
  const { user, loading } = useAuth();
  if (loading) return <p className="center muted">Loading...</p>;
  if (!user) return <Login />;
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="marks" element={<Marks />} />
        <Route path="results" element={<Results />} />
        <Route path="term-reports" element={<TermReports />} />
        <Route path="insights" element={<Insights />} />
        <Route path="exams" element={<Exams />} />
        <Route path="students" element={<Students />} />
        <Route path="setup" element={<Setup />} />
        <Route path="reports" element={<Reports />} />
        <Route path="*" element={<p className="empty">Page not found.</p>} />
      </Route>
    </Routes>
  );
}
