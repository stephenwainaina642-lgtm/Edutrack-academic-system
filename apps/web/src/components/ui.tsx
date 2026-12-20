import type { ReactNode } from "react";

export function Notice({ kind = "error", children }: { kind?: "error" | "ok" | "info"; children: ReactNode }) {
  return <div className={`notice ${kind}`}>{children}</div>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: { id: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={t.id === value}
          className={t.id === value ? "tab active" : "tab"}
          onClick={() => onChange(t.id)}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function Tile({ value, label }: { value: ReactNode; label: string }) {
  return (
    <div className="tile">
      <div className="tile-value">{value}</div>
      <div className="muted">{label}</div>
    </div>
  );
}

/** FEMALE -> "Female", for display. */
export const genderLabel = (g: string | null | undefined) => (g ? g.charAt(0).toUpperCase() + g.slice(1).toLowerCase() : "–");

/** "1 exam", "3 exams". */
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const fmt = (n: number | null | undefined, digits = 1) =>
  n === null || n === undefined ? "–" : n.toFixed(digits).replace(/\.0+$/, "");

export const pct = (n: number | null | undefined) =>
  n === null || n === undefined ? "–" : `${Math.round(n * 100)}%`;

/** Colour band for a percentage, used for cell shading. */
export function band(p: number | null): string {
  if (p === null) return "b-none";
  if (p >= 75) return "b-hi";
  if (p >= 50) return "b-mid";
  if (p >= 35) return "b-low";
  return "b-bad";
}
