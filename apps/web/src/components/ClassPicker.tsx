import { useMemo } from "react";
import { Field } from "./ui";
import { useAuth } from "../lib/auth";
import { useFetch, useSetup } from "../lib/hooks";
import type { Assignment } from "../lib/types";

export interface ClassOption {
  value: string; // "level:ID" or "stream:ID"
  label: string;
}

/**
 * The classes a person can look at. Leadership sees every class and every whole class level
 * (all of Grade 7, say). A teacher sees the classes they teach in or run as class teacher.
 */
export function useClassOptions() {
  const { user } = useAuth();
  const isTeacher = user?.role === "TEACHER";
  const setup = useSetup();
  const mine = useFetch<{ assignments: Assignment[] }>(isTeacher ? "/setup/my-assignments" : null);

  const options = useMemo(() => {
    const levels = setup.data?.classLevels ?? [];
    const allowed = isTeacher
      ? new Set([
          ...(mine.data?.assignments ?? []).map((a) => a.streamId),
          ...levels.flatMap((l) => l.streams.filter((s) => s.classTeacherId === user?.id).map((s) => s.id)),
        ])
      : null;
    const out: ClassOption[] = [];
    for (const l of [...levels].sort((a, b) => a.order - b.order)) {
      const streams = l.streams.filter((s) => !allowed || allowed.has(s.id));
      if (streams.length === 0) continue;
      if (!allowed && streams.length > 1) out.push({ value: `level:${l.id}`, label: `${l.name} (all streams)` });
      for (const s of streams) out.push({ value: `stream:${s.id}`, label: `${l.name} ${s.name}` });
    }
    return out;
  }, [setup.data, mine.data, isTeacher, user?.id]);

  return { options, loading: setup.loading || mine.loading, isTeacher, setup };
}

/** "level:abc" -> "classLevelId=abc". Empty means everything the person may see. */
export function classParams(value: string): string {
  if (value.startsWith("level:")) return `classLevelId=${encodeURIComponent(value.slice(6))}`;
  if (value.startsWith("stream:")) return `streamId=${encodeURIComponent(value.slice(7))}`;
  return "";
}

export function ClassPicker({
  value,
  onChange,
  options,
  allowAll = true,
  label = "Class",
}: {
  value: string;
  onChange: (v: string) => void;
  options: ClassOption[];
  allowAll?: boolean;
  label?: string;
}) {
  return (
    <Field label={label}>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {allowAll && <option value="">All my classes</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Field>
  );
}
