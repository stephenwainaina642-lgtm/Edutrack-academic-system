import { useMemo, useState } from "react";
import { examLabel } from "../lib/examLabel";
import { Empty, Field, Notice, Tile, band, fmt, pct } from "../components/ui";
import { useAuth } from "../lib/auth";
import { downloadCsv, safeFilename } from "../lib/download";
import { errorMessage, useExams, useFetch, useSetup } from "../lib/hooks";
import { toCsv } from "../lib/marksImport";
import type { Assignment, TermReportResponse } from "../lib/types";

export function TermReports() {
  const { user } = useAuth();
  const isTeacher = user?.role === "TEACHER";
  const exams = useExams();
  const setup = useSetup();
  const mine = useFetch<{ assignments: Assignment[] }>(isTeacher ? "/setup/my-assignments" : null);

  const [termId, setTermId] = useState("");
  const [picked, setPicked] = useState<Record<string, string>>({}); // examId -> weight text
  const [streamId, setStreamId] = useState("");
  const [busy, setBusy] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);

  const published = useMemo(() => (exams.data?.exams ?? []).filter((e) => e.status === "PUBLISHED" || e.status === "CLOSED"), [exams.data]);
  const terms = useMemo(() => {
    const seen = new Map<string, string>();
    for (const e of published) if (!seen.has(e.term.id)) seen.set(e.term.id, `${e.term.name} ${e.term.academicYear.name}`);
    return [...seen.entries()].map(([id, label]) => ({ id, label }));
  }, [published]);
  const activeTerm = termId || terms[0]?.id || "";
  const termExams = published.filter((e) => e.term.id === activeTerm);

  const streamOptions = useMemo(() => {
    const all = (setup.data?.classLevels ?? []).flatMap((c) => c.streams.map((s) => ({ id: s.id, label: `${c.name} ${s.name}` })));
    if (!isTeacher) return all;
    const allowed = new Set((mine.data?.assignments ?? []).map((a) => a.streamId));
    return all.filter((s) => allowed.has(s.id));
  }, [setup.data, isTeacher, mine.data]);

  const chosen = termExams.filter((e) => picked[e.id] !== undefined);
  const weights = chosen.map((e) => Number(picked[e.id]));
  const weightsOk = chosen.length > 0 && weights.every((w) => Number.isFinite(w) && w > 0);
  const total = weights.reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0);

  const params = new URLSearchParams();
  if (weightsOk) {
    params.set("examIds", chosen.map((e) => e.id).join(","));
    params.set("weights", weights.join(","));
    if (streamId) params.set("streamId", streamId);
  }
  const report = useFetch<TermReportResponse>(weightsOk ? `/exams/term-report?${params.toString()}` : null);
  const data = report.data;
  const cbc = data?.curriculum === "CBC_CBE";
  const ranked = data ? data.rankingPolicy !== "NONE" : true;
  const label = streamOptions.find((s) => s.id === streamId)?.label ?? "All classes";

  function toggle(id: string, on: boolean) {
    setPicked((p) => {
      const next = { ...p };
      if (on) next[id] = "1";
      else delete next[id];
      return next;
    });
  }

  function changeTerm(id: string) {
    setTermId(id);
    setPicked({});
  }

  async function cards() {
    if (!data) return;
    setBusy(true);
    setPdfError(null);
    try {
      const { downloadTermCards } = await import("../lib/pdf");
      downloadTermCards(data, data.results, label);
    } catch (e) {
      setPdfError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  function exportCsv() {
    if (!data) return;
    const head = [
      ...(ranked ? ["Position"] : []),
      "Admission",
      "Name",
      "Class",
      ...data.exams.map((e) => `${e.name} mean`),
      ...data.subjects.map((s) => `${s.subject} %`),
      "Term mean",
      cbc ? "Level" : "Grade",
      ...(cbc ? [] : data.meanRule === "BEST_SEVEN" ? ["Mean points", "Total points (best 7)"] : ["Points"]),
    ];
    const rows = data.results.map((r) => [
      ...(ranked ? [r.rank] : []),
      r.admissionNumber,
      r.name,
      r.stream,
      ...r.examMeans,
      ...data.subjects.map((s) => r.subjects.find((c) => c.code === s.code)?.percent ?? ""),
      r.meanPercent,
      r.meanGrade,
      ...(cbc ? [] : data.meanRule === "BEST_SEVEN" ? [r.meanPoints ?? "", r.totalPoints] : [r.totalPoints]),
    ]);
    downloadCsv(`${safeFilename(`term report ${data.term.name} ${data.term.year} ${label}`)}.csv`, toCsv([head, ...rows]));
  }

  if (exams.loading || setup.loading) return <p className="muted">Loading...</p>;
  if (terms.length === 0) {
    return (
      <>
        <h2>Term reports</h2>
        <Empty>Term reports combine published exams. Publish at least one exam first.</Empty>
      </>
    );
  }

  return (
    <>
      <h2>Term reports</h2>
      <p className="muted">Combine several published exams of one term into a single term result. Give each exam a weight; the weights are shares, so 30 and 70 mean 30% and 70%.</p>
      <div className="toolbar">
        <Field label="Term">
          <select value={activeTerm} onChange={(e) => changeTerm(e.target.value)}>
            {terms.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Class">
          <select value={streamId} onChange={(e) => setStreamId(e.target.value)}>
            {!isTeacher && <option value="">All classes</option>}
            {isTeacher && !streamId && <option value="">All my classes</option>}
            {streamOptions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <div className="subject-picks">
        {termExams.map((e) => {
          const on = picked[e.id] !== undefined;
          const w = Number(picked[e.id]);
          return (
            <div key={e.id} className="subject-pick">
              <label className="check">
                <input type="checkbox" checked={on} onChange={(ev) => toggle(e.id, ev.target.checked)} />
                <span>{examLabel(e)}</span>
              </label>
              {on && (
                <label className="field inline">
                  <span>Weight</span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={picked[e.id]}
                    onChange={(ev) => setPicked((p) => ({ ...p, [e.id]: ev.target.value }))}
                    style={{ width: 80 }}
                  />
                  {Number.isFinite(w) && w > 0 && total > 0 && <span className="muted">{fmt((w / total) * 100)}%</span>}
                </label>
              )}
            </div>
          );
        })}
      </div>

      {chosen.length === 0 && <Notice kind="info">Tick the exams to include in the term result.</Notice>}
      {chosen.length > 0 && !weightsOk && <Notice>Every chosen exam needs a weight above zero.</Notice>}
      {report.error && <Notice>{report.error}</Notice>}
      {pdfError && <Notice>{pdfError}</Notice>}

      {data && (
        <>
          <section className="tiles">
            <Tile value={data.summary.count} label="Learners with results" />
            <Tile value={data.summary.mean === null ? "–" : `${fmt(data.summary.mean)}%`} label="Term mean" />
            <Tile value={data.summary.highest === null ? "–" : `${fmt(data.summary.highest)}%`} label="Highest" />
            <Tile value={data.summary.lowest === null ? "–" : `${fmt(data.summary.lowest)}%`} label="Lowest" />
            <Tile value={pct(data.summary.passRate)} label="At or above 50%" />
          </section>

          <div className="toolbar between">
            <span className="muted">
              {data.exams.map((e) => `${e.name} ${e.sharePercent}%`).join(" · ")}
            </span>
            <div className="row">
              <button className="ghost" onClick={exportCsv}>
                Export CSV
              </button>
              <button onClick={cards} disabled={busy || data.results.length === 0}>
                {busy ? "Preparing..." : `Term report cards (${data.results.length})`}
              </button>
            </div>
          </div>

          {data.results.length === 0 ? (
            <Empty>No learners found for this selection.</Empty>
          ) : (
            <div className="table-wrap">
              <table className="results">
                <thead>
                  <tr>
                    {ranked && <th className="num">Pos</th>}
                    <th>Adm</th>
                    <th>Name</th>
                    <th>Class</th>
                    {data.exams.map((e) => (
                      <th key={e.id} className="num" title={`${e.name} mean`}>
                        {e.name.length > 9 ? e.name.slice(0, 8) + "…" : e.name}
                      </th>
                    ))}
                    {data.subjects.map((s) => (
                      <th key={s.code} className="num" title={s.subject}>
                        {s.subject.length > 9 ? s.code : s.subject}
                      </th>
                    ))}
                    <th className="num">Term mean</th>
                    <th>{cbc ? "Level" : "Grade"}</th>
                    {data.meanRule === "BEST_SEVEN" && <th className="num" title="Mean of the best seven subjects, in points">Mean pts</th>}
                    {!cbc && <th className="num">{data.meanRule === "BEST_SEVEN" ? "Total" : "Pts"}</th>}
                  </tr>
                </thead>
                <tbody>
                  {data.results.map((r) => (
                    <tr key={r.studentId}>
                      {ranked && <td className="num strong">{r.rank ?? "–"}</td>}
                      <td>{r.admissionNumber}</td>
                      <td>{r.name}</td>
                      <td>{r.stream}</td>
                      {r.examMeans.map((m, i) => (
                        <td key={i} className="num">
                          {fmt(m)}
                        </td>
                      ))}
                      {data.subjects.map((s) => {
                        const c = r.subjects.find((x) => x.code === s.code);
                        return (
                          <td
                            key={s.code}
                            className={`num ${band(c?.percent ?? null)}${data.meanRule === "BEST_SEVEN" && c?.percent != null && c.counted === false ? " not-counted" : ""}`}
                          >
                            {c?.percent === null || c === undefined ? "–" : `${c.percent}${c.grade ? ` ${c.grade}` : ""}`}
                          </td>
                        );
                      })}
                      <td className="num strong">{fmt(r.meanPercent)}</td>
                      <td>
                        {r.meanGrade ?? "–"}
                        {r.bestSeven && !r.bestSeven.complete ? <span className="muted"> *</span> : null}
                      </td>
                      {data.meanRule === "BEST_SEVEN" && <td className="num">{r.meanPoints ?? "–"}</td>}
                      {!cbc && <td className="num">{r.totalPoints}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="muted">An exam a learner missed is left out and its weight is shared among the others; it is never counted as zero.</p>
          {data.groupsMissing && (
            <Notice kind="error">
              The term grade could not be worked out properly because the subjects have no groups. Open Setup, Subjects and set each subject's group, or press Apply
              defaults on the School profile page.
            </Notice>
          )}
          {data.meanRule === "BEST_SEVEN" && (
            <p className="muted">
              The term grade comes from the best seven subjects, in points. Faded subjects are not among them. A * means fewer than seven subjects could be counted.
            </p>
          )}
        </>
      )}
    </>
  );
}
