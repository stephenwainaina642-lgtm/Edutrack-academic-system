import { useEffect, useMemo, useState } from "react";
import { examLabel } from "../lib/examLabel";
import { ClassPicker, classParams, useClassOptions } from "../components/ClassPicker";
import { Empty, Field, Notice, Tile, fmt } from "../components/ui";
import { downloadCsv, downloadXlsx, safeFilename } from "../lib/download";
import { errorMessage, useExams, useFetch } from "../lib/hooks";
import type { ClassAnalysisResponse } from "../lib/types";

const signed = (n: number | null) => (n === null ? "–" : `${n > 0 ? "+" : ""}${fmt(n)}`);

function Bar({ value, kind }: { value: number | null; kind: "female" | "male" | "class" }) {
  const v = Math.max(0, Math.min(100, value ?? 0));
  return (
    <div className="bar-track" title={value === null ? "No marks" : `${fmt(value)}%`}>
      <div className={`bar-fill ${kind}`} style={{ width: `${v}%` }} />
    </div>
  );
}

export function ClassAnalysis() {
  const exams = useExams();
  const { options, loading: classesLoading } = useClassOptions();
  const [examId, setExamId] = useState("");
  const [cls, setCls] = useState("");
  const [busy, setBusy] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);

  const available = useMemo(() => (exams.data?.exams ?? []).filter((e) => e.status !== "DRAFT"), [exams.data]);
  useEffect(() => {
    if (!examId && available.length > 0) setExamId(available[0].id);
  }, [available, examId]);

  const params = [`examId=${examId}`, classParams(cls)].filter(Boolean).join("&");
  const report = useFetch<ClassAnalysisResponse>(examId ? `/forms/class-analysis?${params}` : null);
  const data = report.data;
  const label = options.find((o) => o.value === cls)?.label ?? "All classes";
  const a = data?.analysis;
  const female = a?.genderOverall.find((g) => g.group === "Female");
  const male = a?.genderOverall.find((g) => g.group === "Male");
  const gap = female?.mean != null && male?.mean != null ? female.mean - male.mean : null;
  const provisional = data && (data.exam.status === "OPEN" || data.exam.status === "MARKING");

  async function pdf() {
    if (!data) return;
    setBusy(true);
    setPdfError(null);
    try {
      const { downloadClassAnalysis } = await import("../lib/pdfForms");
      downloadClassAnalysis(data, label);
    } catch (e) {
      setPdfError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function csv() {
    if (!data) return;
    const { classAnalysisCsv } = await import("../lib/pdfForms");
    downloadCsv(`${safeFilename(`${label} analysis ${data.exam.name}`)}.csv`, classAnalysisCsv(data));
  }

  async function excel() {
    if (!data) return;
    const { classAnalysisWorkbook } = await import("../lib/analysisXlsx");
    downloadXlsx(`${safeFilename(`${label} analysis ${data.exam.name}`)}.xlsx`, classAnalysisWorkbook(data));
  }

  if (exams.loading || classesLoading) return <p className="muted">Loading...</p>;
  if (available.length === 0) {
    return (
      <>
        <h2>Class analysis</h2>
        <Empty>No examinations yet. Analysis appears once an exam is open for marking.</Empty>
      </>
    );
  }

  return (
    <>
      <h2>Class analysis</h2>
      <p className="muted">Subjects ranked by class mean, gender comparison, and how many learners sit at each performance level.</p>
      <div className="toolbar">
        <Field label="Examination">
          <select value={examId} onChange={(e) => setExamId(e.target.value)}>
            {available.map((e) => (
              <option key={e.id} value={e.id}>
                {examLabel(e)} · {e.term?.name} {e.term?.academicYear?.name}
              </option>
            ))}
          </select>
        </Field>
        <ClassPicker value={cls} onChange={setCls} options={options} />
      </div>

      {provisional && <Notice kind="info">Marking is still going on, so these figures are provisional.</Notice>}
      {report.error && <Notice>{report.error}</Notice>}
      {pdfError && <Notice>{pdfError}</Notice>}
      {report.loading && <p className="muted">Working it out...</p>}

      {data && a && (
        <>
          <section className="tiles">
            <Tile value={a.learners} label="Learners" />
            <Tile value={a.classMean === null ? "–" : `${fmt(a.classMean)}%`} label={`Class mean${a.classLevel ? ` (${a.classLevel})` : ""}`} />
            <Tile value={a.subjectRanking[0]?.subject ?? "–"} label="Strongest subject" />
            <Tile value={a.subjectRanking.at(-1)?.subject ?? "–"} label="Weakest subject" />
            <Tile value={gap === null ? "–" : `${signed(gap)} pts`} label="Girls minus boys" />
          </section>

          <div className="toolbar between">
            <span className="muted">
              {data.exam.name} · {data.exam.scaleName}
              {a.withoutResult > 0 ? ` · ${a.withoutResult} learner(s) have no result yet` : ""}
            </span>
            <div className="row">
              <button className="ghost" onClick={excel}>
                Export Excel
              </button>
              <button className="ghost" onClick={csv}>
                Export CSV
              </button>
              <button onClick={pdf} disabled={busy || a.learners === 0}>
                {busy ? "Preparing..." : "Download analysis (PDF)"}
              </button>
            </div>
          </div>

          {a.learners === 0 ? (
            <Empty>No learners with results for this selection.</Empty>
          ) : (
            <>
              <h3>Subjects, best to weakest</h3>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Position</th>
                      <th>Subject</th>
                      <th className="num">Class mean</th>
                      <th>Level</th>
                      <th className="num">Learners counted</th>
                    </tr>
                  </thead>
                  <tbody>
                    {a.subjectRanking.map((s) => (
                      <tr key={s.code}>
                        <td>{s.position}</td>
                        <td>{s.subject}</td>
                        <td className="num">{s.mean === null ? "–" : `${fmt(s.mean)}%`}</td>
                        <td>{s.level ?? "–"}</td>
                        <td className="num">{s.counted}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="muted small">Absent, exempt and missing marks are left out of every average. A real score of 0 is counted.</p>

              <h3>Gender analysis</h3>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Group</th>
                      <th className="num">Learners</th>
                      <th className="num">Average</th>
                      <th className="num">Against class average</th>
                      <th>Level</th>
                      <th style={{ width: "30%" }} />
                    </tr>
                  </thead>
                  <tbody>
                    {a.genderOverall.map((g) => (
                      <tr key={g.group}>
                        <td>{g.group}</td>
                        <td className="num">{g.learners}</td>
                        <td className="num">{g.mean === null ? "–" : `${fmt(g.mean)}%`}</td>
                        <td className="num">{signed(g.difference)}</td>
                        <td>{g.level ?? "–"}</td>
                        <td>
                          <Bar value={g.mean} kind={g.group === "Female" ? "female" : g.group === "Male" ? "male" : "class"} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <h3>Gender by subject</h3>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Subject</th>
                      <th className="num">Girls</th>
                      <th className="num">Boys</th>
                      <th className="num">Class</th>
                      <th className="num">Girls vs class</th>
                      <th className="num">Boys vs class</th>
                      <th style={{ width: "22%" }}>
                        <span className="legend female">Girls</span> <span className="legend male">Boys</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {a.genderBySubject.map((s) => (
                      <tr key={s.code}>
                        <td>{s.subject}</td>
                        <td className="num">{s.female === null ? "–" : fmt(s.female)}</td>
                        <td className="num">{s.male === null ? "–" : fmt(s.male)}</td>
                        <td className="num">{s.class === null ? "–" : fmt(s.class)}</td>
                        <td className="num">{signed(s.femaleDifference)}</td>
                        <td className="num">{signed(s.maleDifference)}</td>
                        <td>
                          <Bar value={s.female} kind="female" />
                          <Bar value={s.male} kind="male" />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <h3>Performance levels</h3>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Learners at each level</th>
                      {a.levelOrder.map((l) => (
                        <th key={l} className="num">
                          {l}
                        </th>
                      ))}
                      <th className="num">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {a.distribution.map((d) => (
                      <tr key={d.group}>
                        <td>{d.group}</td>
                        {a.levelOrder.map((l) => (
                          <td key={l} className="num">
                            {d.counts[l] ?? 0}
                            <span className="muted small"> ({Math.round((d.percents[l] ?? 0) * 100)}%)</span>
                          </td>
                        ))}
                        <td className="num">{d.total}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
    </>
  );
}
