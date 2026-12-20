import { useEffect, useMemo, useState } from "react";
import { examLabel } from "../lib/examLabel";
import { Link } from "react-router-dom";
import { ClassPicker, classParams, useClassOptions } from "../components/ClassPicker";
import { Empty, Field, Notice, Tile, fmt } from "../components/ui";
import { errorMessage, useExams, useFetch } from "../lib/hooks";
import type { ReportForm, ReportFormsResponse } from "../lib/types";

export function ReportForms() {
  const exams = useExams();
  const { options, loading: classesLoading } = useClassOptions();
  const [endId, setEndId] = useState("");
  const [midId, setMidId] = useState("");
  const [cls, setCls] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);

  const published = useMemo(() => (exams.data?.exams ?? []).filter((e) => e.status === "PUBLISHED" || e.status === "CLOSED"), [exams.data]);
  useEffect(() => {
    if (!endId && published.length > 0) setEndId(published[0].id);
  }, [published, endId]);
  useEffect(() => {
    if (!cls && options.length > 0) setCls(options[0].value);
  }, [options, cls]);

  const endExam = published.find((e) => e.id === endId);
  // A mid-term exam has to be from the same term as the end-term exam.
  const midChoices = published.filter((e) => e.id !== endId && e.term.id === endExam?.term.id);
  useEffect(() => {
    if (midId && !midChoices.some((e) => e.id === midId)) setMidId("");
  }, [midChoices, midId]);

  const params = [`endExamId=${endId}`, midId ? `midExamId=${midId}` : "", classParams(cls)].filter(Boolean).join("&");
  const report = useFetch<ReportFormsResponse>(endId && cls ? `/forms/report-forms?${params}` : null);
  const data = report.data;
  const label = options.find((o) => o.value === cls)?.label ?? "Class";
  const suggested = data?.forms.filter((f) => f.remarkIsSuggested).length ?? 0;

  async function print(key: string, forms: ReportForm[]) {
    if (!data) return;
    setBusy(key);
    setPdfError(null);
    try {
      const { downloadReportForms } = await import("../lib/pdfForms");
      downloadReportForms(data, forms, label);
    } catch (e) {
      setPdfError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  if (exams.loading || classesLoading) return <p className="muted">Loading...</p>;
  if (published.length === 0) {
    return (
      <>
        <h2>Report forms</h2>
        <Empty>Report forms are printed from published results. Publish an examination first.</Empty>
      </>
    );
  }

  return (
    <>
      <h2>Report forms</h2>
      <p className="muted">
        Learner report forms for CBC: mid-term and end-term side by side with a remark for each learning area, the overall level, and the
        facilitator's remarks. One page per learner.
      </p>
      <div className="toolbar">
        <Field label="End-term examination">
          <select value={endId} onChange={(e) => setEndId(e.target.value)}>
            {published.map((e) => (
              <option key={e.id} value={e.id}>
                {examLabel(e)} · {e.term.name} {e.term.academicYear.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Mid-term examination (optional)">
          <select value={midId} onChange={(e) => setMidId(e.target.value)}>
            <option value="">None</option>
            {midChoices.map((e) => (
              <option key={e.id} value={e.id}>
                {examLabel(e)}
              </option>
            ))}
          </select>
        </Field>
        <ClassPicker value={cls} onChange={setCls} options={options} allowAll={false} />
      </div>

      {report.error && <Notice>{report.error}</Notice>}
      {pdfError && <Notice>{pdfError}</Notice>}
      {report.loading && <p className="muted">Preparing the forms...</p>}

      {data && (
        <>
          <section className="tiles">
            <Tile value={data.forms.length} label="Report forms" />
            <Tile value={data.term.name} label={`Term, ${data.term.year}`} />
            <Tile value={data.opening ? new Date(data.opening).toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "Not set"} label="Next term opens" />
          </section>

          {suggested > 0 && (
            <Notice kind="info">
              {suggested} form(s) use suggested facilitator remarks. Class teachers can write their own under{" "}
              <Link to="/class-records">Attendance and remarks</Link>.
            </Notice>
          )}
          {!data.school.address && (
            <Notice kind="info">
              The letterhead has no address or motto yet. Add them in <Link to="/school-profile">School profile</Link>.
            </Notice>
          )}
          {!data.opening && <Notice kind="info">The opening date shows "To be announced" until the next term is added in Setup.</Notice>}

          <div className="toolbar between">
            <span className="muted">
              {data.examNames.mid ? `${data.examNames.mid} and ` : ""}
              {data.examNames.end}
            </span>
            <button onClick={() => print("all", data.forms)} disabled={busy !== null || data.forms.length === 0}>
              {busy === "all" ? "Preparing..." : `Download all (${data.forms.length}) as PDF`}
            </button>
          </div>

          {data.forms.length === 0 ? (
            <Empty>No learners with results in this class.</Empty>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Learner</th>
                    <th className="num">Total</th>
                    <th className="num">Average</th>
                    <th>Overall level</th>
                    <th className="num">Points</th>
                    <th>Facilitator's remark</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {data.forms.map((f) => (
                    <tr key={f.studentId}>
                      <td>
                        {f.name}
                        <div className="muted small">{f.admissionNumber}</div>
                      </td>
                      <td className="num">{f.totals.total}</td>
                      <td className="num">{f.totals.average === null ? "–" : fmt(f.totals.average)}</td>
                      <td>{f.totals.overallLevel ?? "–"}</td>
                      <td className="num">{f.totals.points ?? "–"}</td>
                      <td className="small">
                        {f.facilitatorRemark || <span className="muted">None</span>}
                        {f.remarkIsSuggested && f.facilitatorRemark && <span className="badge-soft">suggested</span>}
                      </td>
                      <td>
                        <button className="ghost" onClick={() => print(f.studentId, [f])} disabled={busy !== null}>
                          {busy === f.studentId ? "..." : "PDF"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </>
  );
}
