import { Navigate, Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { useAuth } from "./lib/auth";
import { Account } from "./pages/Account";
import { Dashboard } from "./pages/Dashboard";
import { Exams } from "./pages/Exams";
import { Insights } from "./pages/Insights";
import { Login } from "./pages/Login";
import { Marks } from "./pages/Marks";
import { Platform } from "./pages/Platform";
import { Reports } from "./pages/Reports";
import { Results } from "./pages/Results";
import { Setup } from "./pages/Setup";
import { Students } from "./pages/Students";
import { TermReports } from "./pages/TermReports";

export function App() {
  const { user, loading } = useAuth();
  if (loading) return <p className="center muted">Loading...</p>;
  if (!user) return <Login />;
  if (user.mustChangePassword) return <Account forced />;
  const platform = user.role === "SUPER_ADMIN";
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={platform ? <Navigate to="/platform" replace /> : <Dashboard />} />
        <Route path="platform" element={platform ? <Platform /> : <Navigate to="/" replace />} />
        <Route path="account" element={<Account />} />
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
