import { NavLink, Outlet } from "react-router-dom";
import { useAuth, type Role } from "../lib/auth";

const MANAGERS: Role[] = ["SUPER_ADMIN", "SCHOOL_ADMIN", "PRINCIPAL", "EXAM_OFFICER"];
const ADMINS: Role[] = ["SUPER_ADMIN", "SCHOOL_ADMIN", "PRINCIPAL"];

const LINKS: { to: string; label: string; roles?: Role[] }[] = [
  { to: "/", label: "Overview" },
  { to: "/marks", label: "Marks" },
  { to: "/results", label: "Results" },
  { to: "/term-reports", label: "Term reports" },
  { to: "/insights", label: "Insights" },
  { to: "/exams", label: "Exams", roles: MANAGERS },
  { to: "/students", label: "Students", roles: MANAGERS },
  { to: "/setup", label: "Setup", roles: ADMINS },
  { to: "/reports", label: "Reports" },
];

export function Layout() {
  const { user, logout } = useAuth();
  // Platform administrators are not part of any school, so they only get the platform console.
  const links =
    user?.role === "SUPER_ADMIN"
      ? [{ to: "/platform", label: "Platform" }]
      : LINKS.filter((l) => !l.roles || (user && l.roles.includes(user.role)));
  return (
    <div className="shell">
      <header>
        <strong>EduTrack</strong>
        <nav className="nav">
          {links.map((l) => (
            <NavLink key={l.to} to={l.to} end={l.to === "/"} className={({ isActive }) => (isActive ? "active" : "")}>
              {l.label}
            </NavLink>
          ))}
        </nav>
        <span className="spacer" />
        <NavLink to="/account" className="muted who">
          {user?.firstName} {user?.lastName} · {user?.role.replace(/_/g, " ").toLowerCase()}
        </NavLink>
        <button className="ghost" onClick={logout}>
          Sign out
        </button>
      </header>
      <main className="content">
        <Outlet />
      </main>
    </div>
  );
}
