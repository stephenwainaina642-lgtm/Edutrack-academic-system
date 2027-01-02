import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { roleLabel, useAuth, type Role } from "../lib/auth";
import { schoolTypeLabel } from "../lib/schoolTypes";
import { ACADEMIC_OFFICE, BOARDING_OFFICE, FEE_OFFICE, LEADERSHIP, LEARNER_ADMIN, MARK_ENTRY, RECORD_KEEPERS, REPORT_USERS, RESULT_VIEWERS, TEACHING_DOCS } from "../lib/permissions";
import { moduleOn, type ModuleId } from "../lib/modules";
import { api } from "../lib/api";
import { Icon } from "./Icon";
import { Notice } from "./ui";
import { NotificationBell } from "./NotificationBell";

interface NavItem {
  to: string;
  label: string;
  icon: string;
  roles?: Role[];
  /** Shown only for schools that follow the CBC curriculum. */
  cbcOnly?: boolean;
  /** Hidden when the platform has switched this module off for the school. */
  module?: ModuleId;
  /** Shown only in an independent teacher's personal workspace. */
  independentOnly?: boolean;
  /** Hidden in a personal workspace, which has one user. */
  schoolsOnly?: boolean;
}

/** Shows an independent teacher how much of the trial or subscription is left, and warns when it has ended. */
function SubscriptionBanner() {
  const [s, setS] = useState<{ state: "TRIAL" | "ACTIVE" | "EXPIRED"; daysLeft: number } | null>(null);
  const location = useLocation();
  useEffect(() => {
    api<{ state: "TRIAL" | "ACTIVE" | "EXPIRED"; daysLeft: number }>("/billing/status").then(setS).catch(() => setS(null));
  }, [location.pathname]);
  if (!s || (s.state === "ACTIVE" && s.daysLeft > 14)) return null;
  const text =
    s.state === "EXPIRED"
      ? "Your access has ended. You can still view and download your records. Subscribe to add or change them."
      : s.state === "TRIAL"
        ? `Free trial: ${s.daysLeft} day${s.daysLeft === 1 ? "" : "s"} left.`
        : `Your subscription ends in ${s.daysLeft} day${s.daysLeft === 1 ? "" : "s"}.`;
  return (
    <Notice kind={s.state === "EXPIRED" ? "error" : "info"}>
      {text} <NavLink to="/billing">Subscription</NavLink>
    </Notice>
  );
}

const GROUPS: { label: string; items: NavItem[] }[] = [
  { label: "Overview", items: [{ to: "/", label: "Dashboard", icon: "home" }] },
  {
    label: "Assessment",
    items: [
      { to: "/exams", label: "Examinations", icon: "clipboard", roles: ACADEMIC_OFFICE },
      { to: "/marks", label: "Marks entry", icon: "marks", roles: MARK_ENTRY },
      { to: "/results", label: "Results", icon: "file", roles: RESULT_VIEWERS },
      { to: "/class-analysis", label: "Class analysis", icon: "chart", roles: RESULT_VIEWERS, module: "analysis" },
      { to: "/term-reports", label: "Term reports", icon: "layers", roles: RESULT_VIEWERS, module: "term_reports" },
      { to: "/report-forms", label: "Report forms", icon: "award", roles: RESULT_VIEWERS, cbcOnly: true, module: "report_cards" },
    ],
  },
  {
    label: "Learners",
    items: [
      { to: "/students", label: "Learners", icon: "users", roles: LEARNER_ADMIN },
      { to: "/class-records", label: "Attendance and remarks", icon: "check", roles: RECORD_KEEPERS, module: "records" },
      { to: "/teaching", label: "Lesson plans", icon: "file", roles: TEACHING_DOCS, module: "lesson_plans" },
      { to: "/insights", label: "Performance insights", icon: "trend", roles: RESULT_VIEWERS, module: "analysis" },
      { to: "/assistant", label: "School assistant", icon: "spark", roles: ACADEMIC_OFFICE, module: "assistant" },
    ],
  },
  {
    label: "School",
    items: [
      { to: "/timetable", label: "Timetable", icon: "layers", module: "timetable" },
      { to: "/fees", label: "School fees", icon: "award", roles: FEE_OFFICE, module: "fees" },
      { to: "/boarding", label: "Boarding", icon: "school", roles: BOARDING_OFFICE, module: "boarding" },
      { to: "/reports", label: "Teacher reports", icon: "file", roles: REPORT_USERS, module: "teacher_reports" },
      { to: "/billing", label: "Subscription", icon: "award", independentOnly: true },
      { to: "/plan", label: "Your plan", icon: "layers", roles: LEADERSHIP },
      { to: "/staff", label: "Staff and invitations", icon: "users", roles: LEADERSHIP, schoolsOnly: true },
      { to: "/classes", label: "Classes and teachers", icon: "school", roles: LEADERSHIP },
      { to: "/promotion", label: "Year-end promotion", icon: "up", roles: LEADERSHIP, module: "promotion" },
      { to: "/school-profile", label: "School profile", icon: "shield", roles: LEADERSHIP },
      { to: "/setup", label: "Setup", icon: "settings", roles: LEADERSHIP },
    ],
  },
];

const PLATFORM_GROUPS = [{ label: "Platform", items: [{ to: "/platform", label: "Schools", icon: "shield" }] as NavItem[] }];

const todayLabel = () =>
  new Date().toLocaleDateString("en-KE", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

export function Layout() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const location = useLocation();
  useEffect(() => setOpen(false), [location.pathname]);

  const solo = user?.school?.accountType === "INDEPENDENT_TEACHER";

  // Platform administrators are not part of any school, so they only get the platform console.
  const groups = (user?.role === "SUPER_ADMIN" ? PLATFORM_GROUPS : GROUPS)
    .map((g) => ({
      ...g,
      items: g.items.filter(
        (i) => (!i.roles || (user && i.roles.includes(user.role))) && (!i.cbcOnly || user?.school?.curriculum === "CBC_CBE") && (!i.module || moduleOn(user, i.module)) && (!i.independentOnly || solo) && (!i.schoolsOnly || !solo),
      ),
    }))
    .filter((g) => g.items.length > 0);
  const initials = `${user?.firstName?.[0] ?? ""}${user?.lastName?.[0] ?? ""}`.toUpperCase();

  return (
    <div className={`app${open ? " menu-open" : ""}`}>
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">E</div>
          <div>
            <div className="brand-name">EduTrack</div>
            <div className="brand-sub">Examination analysis</div>
          </div>
        </div>
        {user?.school && (
          <div className="school-card">
            <strong>{user.school.name}</strong>
            <span>{user.school.schoolType ? schoolTypeLabel(user.school.schoolType) : user.school.curriculum === "CBC_CBE" ? "CBC / CBE" : "8-4-4 / KCSE"}</span>
          </div>
        )}
        <nav className="nav-groups" aria-label="Main">
          {groups.map((g) => (
            <div key={g.label}>
              <div className="nav-label">{g.label}</div>
              {g.items.map((i) => (
                <NavLink key={i.to} to={i.to} end={i.to === "/"} className={({ isActive }) => `nav-link${isActive ? " active" : ""}`}>
                  <Icon name={i.icon} />
                  {i.label}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="side-foot">
          <NavLink to="/account" className="who-card">
            <span className="avatar">{initials}</span>
            <span>
              <strong>
                {user?.firstName} {user?.lastName}
              </strong>
              <span>{user ? roleLabel(user.role) : ""}</span>
            </span>
          </NavLink>
          <button className="ghost" onClick={logout}>
            Sign out
          </button>
        </div>
      </aside>
      <div className="scrim" onClick={() => setOpen(false)} />
      <div className="main">
        <header className="masterbar">
          <strong>{user?.school?.name ?? "EduTrack platform"}</strong>
          <span className="dot" aria-hidden="true" />
          <span>{todayLabel()}</span>
          <span className="spacer" />
          {user?.role !== "SUPER_ADMIN" && <NotificationBell />}
        </header>
        <div className="topbar">
          <button className="ghost" onClick={() => setOpen(true)} aria-label="Open menu">
            <Icon name="menu" />
          </button>
          <strong>EduTrack</strong>
          <span className="spacer" />
          {user?.role !== "SUPER_ADMIN" && <NotificationBell />}
        </div>
        <main className="content">
          {solo && <SubscriptionBanner />}
          <Outlet />
        </main>
      </div>
    </div>
  );
}
