import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import type { Exam, SetupOverview } from "./types";

export function useFetch<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(path !== null);

  const load = useCallback(async () => {
    if (path === null) {
      setData(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      setData(await api<T>(path));
    } catch (e) {
      setData(null);
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    void load();
  }, [load]);

  return { data, error, loading, reload: load };
}

export const useSetup = () => useFetch<SetupOverview>("/setup/overview");
export const useExams = () => useFetch<{ exams: Exam[] }>("/exams");

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : "Something went wrong";
}
