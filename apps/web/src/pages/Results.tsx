import { useEffect, useMemo, useState } from "react";
import { examLabel } from "../lib/examLabel";
import { GuardianMessages } from "../components/GuardianMessages";
import { Empty, Field, Notice, Tabs, Tile, band, fmt, pct } from "../components/ui";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { moduleOn } from "../lib/modules";
import { downloadCsv, safeFilename } from "../lib/download";
import { errorMessage, useExams, useFetch, useSetup } from "../lib/hooks";
import { toCsv } from "../lib/marksImport";
import type { Assignment, AnalysisResponse, ReportCardsResponse, ResultsResponse, StudentResult, SubjectCell } from "../lib/types";

function cell(c: SubjectCell) {
  if (c.status === "ABSENT") return { text: "ABS", cls: "b-none" };
  if (c.status === "EXEMPT") return { text: "EX", cls: "b-none" };
  if (c.percent === null) return { text: "–", cls: "b-none" };
  return { text: `${c.percent}${c.grade ? ` ${c.grade}` : ""}`, cls: band(c.percent) };
}

export function Results() {
  const { user } = useAuth();
  const isTeacher = user?.role === "TEACHER";
  const exams = useExams();
  const setup = useSetup();
  const mine = useFetch<{ assignments: Assignment[] }>(isTeacher ? "/setup/my-assignments" : null);

  const [examId, setExamId] = useState("");
  const [streamId, setStreamId] = useState("");
  const [tab, setTab] = useState<"rankings" | "subjects">("rankings");
  const [busy, setBusy] = useState<string | null>(null);
  const [showMessages, setShowMessages] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);

  const available = useMemo(() => (exams.data?.exams ?? []).filter((e) => e.status !== "DRAFT"), [exams.data]);
  useEffect(() => {
    if (!examId && available.length > 0) setExamId(available[0].id);
  }, [available, examId]);

  const streamOptions = useMemo(() => {
    const all = (setup.data?.classLevels ?? []).flatMap((c) => c.streams.map((s) => ({ id: s.id, label: `${c.name} ${s.name}` })));
    if (!isTeacher) return all;
    const allowed = new Set((mine.data?.assignments ?? []).map((a) => a.streamId));
    return all.filter((s) => allowed.has(s.id));
  }, [setup.data, isTeacher, mine.data]);

  const query = streamId ? `?streamId=${streamId}` : "";
  const results = useFetch<ResultsResponse>(examId ? `/exams/${examId}/results${query}` : null);
  const analysis = useFetch<AnalysisResponse>(examId ? `/exams/${examId}/analysis${query}` : null);

  const exam = available.find((e) => e.id === examId);
  const data = results.data;
  const gradeOrder = analysis.data?.gradeOrder ?? [];
  const cbc = data?.exam.curriculum === "CBC_CBE";
  const best7 = data?.exam.meanRule === "BEST_SEVEN";
  const ranked = data ? data.exam.rankingPolicy !== "NONE" : true;
  const label = streamOptions.find((s) => s.id === streamId)?.label ?? "All classes";
  const canMessage = ["SUPER_ADMIN", "SCHOOL_ADMIN", "PRINCIPAL", "EXAM_OFFICER"].includes(user?.role ?? "") && moduleOn(user, "guardian_messages");
  const cardsOn = moduleOn(user, "report_cards");
  const published = exam?.status === "PUBLISHED" || exam?.status === "CLOSED";
  const provisional = exam && (exam.status === "OPEN" || exam.status === "MARKING");

  async function withCards(key: string, run: (cards: ReportCardsResponse) => Promise<void> | void) {
    setBusy(key);
    setPdfError(null);
    try {
      const cards = await api<ReportCardsResponse>(`/exams/${examId}/report-cards${query}`);
      await run(cards);
    } catch (e) {
      setPdfError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  const oneCard = (s: StudentResult) =>
    withCards(s.studentId, async (cards) => {
      const { downloadReportCards } = await import("../lib/pdf");
      const full = cards.results.find((r) => r.studentId === s.studentId);
      if (full) downloadReportCards(cards, [full], label);
    });

  const allCards = () =>
    withCards("all", async (cards) => {
      const { downloadReportCards } = await import("../lib/pdf");
      const list = [...cards.results].sort((a, b) => a.stream.localeCompare(b.stream) || a.name.localeCompare(b.name));
      downloadReportCards(cards, list, label);
    });

  const summaryPdf = () =>
    withCards("summary", async (cards) => {
      const { downloadExamSummary } = await import("../lib/pdf");
      downloadExamSummary(cards, label);
    });

  function exportCsv() {
    if (!data) return;
    const head = [...(ranked ? ["Position"] : []), "Admission", "Name", "Class", ...data.subjects.map((s) => `${s.subject} %`), ...data.subjects.map((s) => `${s.subject} grade`), "Mean %", cbc ? "Level" : "Mean grade", ...(cbc ? [] : best7 ? ["Mean points", "Total points (best 7)"] : ["Total points"])];
    const rows = data.results.map((r) => [
      ...(ranked ? [r.rank] : []),
      r.admissionNumber,
      r.name,
      r.stream,
      ...r.subjects.map((c) => (c.status === "PRESENT" ? c.percent : c.status === "ABSENT" ? "ABS" : c.status === "EXEMPT" ? "EX" : "")),
      ...r.subjects.map((c) => c.grade),
      r.meanPercent,
      r.meanGrade,
      ...(cbc ? [] : best7 ? [r.meanPoints ?? "", r.totalPoints] : [r.totalPoints]),
    ]);
    downloadCsv(`${safeFilename(`results ${data.exam.name} ${label}`)}.csv`, toCsv([head, ...rows]));
  }

  if (exams.loading || setup.loading) return <p className="muted">Loading...</p>;
  if (available.length === 0) {
    return (
      <>
        <h2>Results</h2>
        <Empty>No exam has started yet. Results appear here once an exam is open for marking.</Empty>
      </>
    );
  }

  return (
    <>
      <h2>Results</h2>
      <div className="toolbar">
        <Field label="Exam">
          <select value={examId} onChange={(e) => setExamId(e.target.value)}>
            {available.map((e) => (
              <option key={e.id} value={e.id}>
                {examLabel(e)} ({e.term.name} {e.term.academicYear.name})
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

      {provisional && <Notice kind="info">Marking is still in progress, so these results are provisional.</Notice>}
      {results.error && <Notice>{results.error}</Notice>}
      {pdfError && <Notice>{pdfError}</Notice>}

      {data && (
        <>
          <section className="tiles">
            <Tile value={data.summary.count} label="Learners with results" />
            <Tile value={data.summary.mean === null ? "–" : `${fmt(data.summary.mean)}%`} label="Mean score" />
            <Tile value={data.summary.highest === null ? "–" : `${fmt(data.summary.highest)}%`} label="Highest" />
            <Tile value={data.summary.lowest === null ? "–" : `${fmt(data.summary.lowest)}%`} label="Lowest" />
            <Tile value={pct(data.summary.passRate)} label="At or above 50%" />
          </section>

          <div className="toolbar between">
            <Tabs
              tabs={[
                { id: "rankings", label: cbc ? "Learner results" : "Rankings" },
                { id: "subjects", label: "Subject analysis" },
              ]}
              value={tab}
              onChange={setTab}
            />
            <div className="row">
              <button className="ghost" onClick={exportCsv}>
                Export CSV
              </button>
              <button className="ghost" onClick={summaryPdf} disabled={busy !== null}>
                {busy === "summary" ? "Preparing..." : "Summary PDF"}
              </button>
              {canMessage && (
                <button className="ghost" onClick={() => setShowMessages((v) => !v)} disabled={!published} title={published ? undefined : "Publish the exam first"}>
                  Message guardians
                </button>
              )}
              {cardsOn && (
                <button onClick={allCards} disabled={busy !== null || data.results.length === 0}>
                  {busy === "all" ? "Preparing..." : `Report cards (${data.results.length})`}
                </button>
              )}
            </div>
          </div>

          {canMessage && published && showMessages && <GuardianMessages examId={examId} streamId={streamId} className={label} />}

          {tab === "rankings" &&
            (data.results.length === 0 ? (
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
                      {data.subjects.map((s) => (
                        <th key={s.examSubjectId} className="num" title={s.subject}>
                          {s.subject.length > 9 ? s.code : s.subject}
                        </th>
                      ))}
                      <th className="num">Mean</th>
                      <th>{cbc ? "Level" : "Grade"}</th>
                      {best7 && <th className="num" title="Mean of the best seven subjects, in points">Mean pts</th>}
                      {!cbc && <th className="num" title={best7 ? "Total points of the best seven subjects" : undefined}>{best7 ? "Total" : "Pts"}</th>}
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {data.results.map((r) => (
                      <tr key={r.studentId}>
                        {ranked && <td className="num strong">{r.rank ?? "–"}</td>}
                        <td>{r.admissionNumber}</td>
                        <td>{r.name}</td>
                        <td>{r.stream}</td>
                        {r.subjects.map((c) => {
                          const v = cell(c);
                          return (
                            <td
                              key={c.code}
                              className={`num ${v.cls}${best7 && c.status === "PRESENT" && c.counted === false ? " not-counted" : ""}`}
                              title={best7 && c.status === "PRESENT" && c.counted === false ? "Not among the best seven" : undefined}
                            >
                              {v.text}
                            </td>
                          );
                        })}
                        <td className={`num strong ${band(r.meanPercent)}`}>{r.meanPercent === null ? "–" : r.meanPercent}</td>
                        <td title={r.meanDescriptor ?? undefined}>
                          {r.meanGrade ?? "–"}
                          {r.bestSeven && !r.bestSeven.complete ? (
                            <span className="muted" title={`Only ${r.bestSeven.count} subjects could be counted`}> *</span>
                          ) : null}
                        </td>
                        {best7 && <td className="num">{r.meanPoints ?? "–"}</td>}
                        {!cbc && <td className="num">{r.totalPoints}</td>}
                        <td>
                          <button className="link" onClick={() => void oneCard(r)} disabled={busy !== null}>
                            {busy === r.studentId ? "..." : "Report card"}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}

          {tab === "rankings" && data.exam.groupsMissing && (
            <Notice kind="error">
              The mean grade could not be worked out properly because the subjects have no groups. Open Setup, Subjects and set each subject's group (English, Kiswahili
              and Mathematics are Compulsory), or press Apply defaults on the School profile page.
            </Notice>
          )}
          {tab === "rankings" && best7 && (
            <p className="muted">
              The mean grade comes from the best seven subjects: English, Kiswahili and Mathematics, the best two sciences, the best humanity and the best
              of the rest. Subjects shown faded are not among them. Learners are ranked on mean points, then mean score. A * means fewer than seven
              subjects could be counted, because of an absent, exempt or missing mark; none of these is counted as zero.
            </p>
          )}

          {tab === "subjects" && analysis.data && (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Subject</th>
                    <th className="num">Learners</th>
                    <th className="num">Mean %</th>
                    <th className="num">Highest</th>
                    <th className="num">Lowest</th>
                    <th className="num">At or above 50%</th>
                    <th className="num">Absent</th>
                    <th className="num">Missing</th>
                    <th>Grade distribution</th>
                  </tr>
                </thead>
                <tbody>
                  {analysis.data.subjects.map((s) => (
                    <tr key={s.code}>
                      <td>{s.subject}</td>
                      <td className="num">{s.count}</td>
                      <td className={`num strong ${band(s.mean)}`}>{fmt(s.mean)}</td>
                      <td className="num">{fmt(s.highest)}</td>
                      <td className="num">{fmt(s.lowest)}</td>
                      <td className="num">{pct(s.passRate)}</td>
                      <td className="num">{s.absent}</td>
                      <td className="num">{s.missing}</td>
                      <td>
                        <div className="dist">
                          {gradeOrder
                            .filter((g) => s.distribution[g])
                            .map((g) => (
                              <span key={g} style={{ flexGrow: s.distribution[g] }} title={`${g}: ${s.distribution[g]}`}>
                                {g} {s.distribution[g]}
                              </span>
                            ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="muted small">
            ABS = absent, EX = exempt, – = not entered. These are never counted as zero in a learner's mean or in subject averages.
          </p>
        </>
      )}
    </>
  );
}
