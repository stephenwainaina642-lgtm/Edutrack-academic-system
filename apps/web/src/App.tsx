import { Navigate, Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { useAuth } from "./lib/auth";
import { Account } from "./pages/Account";
import { AcceptInvite } from "./pages/AcceptInvite";
import { ClassAnalysis } from "./pages/ClassAnalysis";
import { ClassRecords } from "./pages/ClassRecords";
import { Teaching } from "./pages/Teaching";
import { Timetable } from "./pages/Timetable";
import { Billing } from "./pages/Billing";
import { Plan } from "./pages/Plan";
import { TeacherSignup } from "./pages/TeacherSignup";
import { Fees } from "./pages/Fees";
import { Boarding } from "./pages/Boarding";
import { Classes } from "./pages/Classes";
import { Dashboard } from "./pages/Dashboard";
import { Exams } from "./pages/Exams";
import { Insights } from "./pages/Insights";
import { Assistant } from "./pages/Assistant";
import { Login } from "./pages/Login";
import { Marks } from "./pages/Marks";
import { Notifications } from "./pages/Notifications";
import { Platform } from "./pages/Platform";
import { Promotion } from "./pages/Promotion";
import { ReportForms } from "./pages/ReportForms";
import { SchoolProfile } from "./pages/SchoolProfile";
import { Reports } from "./pages/Reports";
import { Results } from "./pages/Results";
import { Setup } from "./pages/Setup";
import { Staff } from "./pages/Staff";
import { Students } from "./pages/Students";
import { TermReports } from "./pages/TermReports";

export function App() {
  const { user, loading } = useAuth();
  if (loading) return <p className="center muted">Loading...</p>;
  if (!user) {
    return (
      <Routes>
        <Route path="accept-invite" element={<AcceptInvite />} />
        <Route path="teacher-signup" element={<TeacherSignup />} />
        <Route path="*" element={<Login />} />
      </Routes>
    );
  }
  if (user.mustChangePassword) return <Account forced />;
  // Platform administrators belong to no school, so every school page sends them to the console.
  if (user.role === "SUPER_ADMIN") {
    return (
      <Routes>
        <Route path="accept-invite" element={<AcceptInvite />} />
        <Route element={<Layout />}>
          <Route path="platform" element={<Platform />} />
          <Route path="account" element={<Account />} />
          <Route path="*" element={<Navigate to="/platform" replace />} />
        </Route>
      </Routes>
    );
  }
  return (
    <Routes>
      <Route path="accept-invite" element={<AcceptInvite />} />
      <Route element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="billing" element={<Billing />} />
        <Route path="plan" element={<Plan />} />
        <Route path="marks" element={<Marks />} />
        <Route path="results" element={<Results />} />
        <Route path="term-reports" element={<TermReports />} />
        <Route path="insights" element={<Insights />} />
        <Route path="assistant" element={<Assistant />} />
        <Route path="class-analysis" element={<ClassAnalysis />} />
        <Route path="report-forms" element={<ReportForms />} />
        <Route path="class-records" element={<ClassRecords />} />
        <Route path="timetable" element={<Timetable />} />
        <Route path="teaching" element={<Teaching />} />
        <Route path="fees" element={<Fees />} />
        <Route path="boarding" element={<Boarding />} />
        <Route path="classes" element={<Classes />} />
        <Route path="staff" element={<Staff />} />
        <Route path="promotion" element={<Promotion />} />
        <Route path="school-profile" element={<SchoolProfile />} />
        <Route path="exams" element={<Exams />} />
        <Route path="students" element={<Students />} />
        <Route path="setup" element={<Setup />} />
        <Route path="reports" element={<Reports />} />
        <Route path="notifications" element={<Notifications />} />
        <Route path="account" element={<Account />} />
        <Route path="platform" element={<Navigate to="/" replace />} />
        <Route path="*" element={<p className="empty">Page not found.</p>} />
      </Route>
    </Routes>
  );
}
