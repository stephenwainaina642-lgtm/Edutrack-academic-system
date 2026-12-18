import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { roleLabel, useAuth, type Role } from "../lib/auth";
import { Icon } from "./Icon";

const MANAGERS: Role[] = ["SCHOOL_ADMIN", "PRINCIPAL", "EXAM_OFFICER"];
const ADMINS: Role[] = ["SCHOOL_ADMIN", "PRINCIPAL"];

interface NavItem {
  to: string;
  label: string;
  icon: string;
  roles?: Role[];
}

const GROUPS: { label: string; items: NavItem[] }[] = [
  { label: "Overview", items: [{ to: "/", label: "Dashboard", icon: "home" }] },
  {
    label: "Assessment",
    items: [
      { to: "/exams", label: "Examinations", icon: "clipboard", roles: MANAGERS },
      { to: "/marks", label: "Marks entry", icon: "marks" },
      { to: "/results", label: "Results", icon: "file" },
      { to: "/term-reports", label: "Term reports", icon: "layers" },
    ],
  },
  {
    label: "Learners",
    items: [
      { to: "/students", label: "Students", icon: "users", roles: MANAGERS },
      { to: "/insights", label: "Performance insights", icon: "trend" },
    ],
  },
  {
    label: "School",
    items: [
      { to: "/reports", label: "Teacher reports", icon: "chart" },
      { to: "/setup", label: "Setup", icon: "settings", roles: ADMINS },
    ],
  },
];

const PLATFORM_GROUPS = [{ label: "Platform", items: [{ to: "/platform", label: "Schools", icon: "shield" }] as NavItem[] }];

export function Layout() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const location = useLocation();
  useEffect(() => setOpen(false), [location.pathname]);

  // Platform administrators are not part of any school, so they only get the platform console.
  const groups = (user?.role === "SUPER_ADMIN" ? PLATFORM_GROUPS : GROUPS)
    .map((g) => ({ ...g, items: g.items.filter((i) => !i.roles || (user && i.roles.includes(user.role))) }))
    .filter((g) => g.items.length > 0);
  const initials = `${user?.firstName?.[0] ?? ""}${user?.lastName?.[0] ?? ""}`.toUpperCase();

  return (
    <div className={`app${open ? " menu-open" : ""}`}>
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">
            <Icon name="book" size={20} />
          </div>
          <div>
            <div className="brand-name">EduTrack</div>
            <div className="brand-sub">Examination analysis</div>
          </div>
        </div>
        {user?.school && (
          <div className="school-card">
            <strong>{user.school.name}</strong>
            <span>{user.school.curriculum === "CBC_CBE" ? "CBC / CBE" : "8-4-4 / KCSE"}</span>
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
        <div className="topbar">
          <button className="ghost" onClick={() => setOpen(true)} aria-label="Open menu">
            <Icon name="menu" />
          </button>
          <strong>EduTrack</strong>
        </div>
        <main className="content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
