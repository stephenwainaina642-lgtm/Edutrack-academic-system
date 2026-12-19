import { useEffect, useMemo, useState } from "react";
import { ClassPicker, useClassOptions } from "../components/ClassPicker";
import { Empty, Field, Notice } from "../components/ui";
import { api } from "../lib/api";
import { errorMessage, useFetch } from "../lib/hooks";
import type { LearnerRecord, LearnerRecordsResponse } from "../lib/types";

type Draft = Partial<Pick<LearnerRecord, "daysOpen" | "daysPresent" | "classTeacherComment" | "headTeacherComment" | "cocurricular">>;

export function ClassRecords() {
  const { options, loading, setup } = useClassOptions();
  const [termId, setTermId] = useState("");
  const [cls, setCls] = useState("");
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const terms = useMemo(
    () => (setup.data?.academicYears ?? []).flatMap((y) => y.terms.map((t) => ({ id: t.id, label: `${t.name} ${y.name}`, current: y.current }))),
    [setup.data],
  );
  useEffect(() => {
    if (!termId && terms.length > 0) setTermId((terms.find((t) => t.current) ?? terms[0]).id);
  }, [terms, termId]);

  const streamOptions = options.filter((o) => o.value.startsWith("stream:"));
  useEffect(() => {
    if (!cls && streamOptions.length > 0) setCls(streamOptions[0].value);
  }, [streamOptions, cls]);
  const streamId = cls.startsWith("stream:") ? cls.slice(7) : "";

  const records = useFetch<LearnerRecordsResponse>(termId && streamId ? `/forms/records?termId=${termId}&streamId=${streamId}` : null);
  useEffect(() => setDrafts({}), [termId, streamId]);
  const data = records.data;

  const val = <K extends keyof Draft>(l: LearnerRecord, k: K): LearnerRecord[K] => (drafts[l.studentId]?.[k] ?? l[k]) as LearnerRecord[K];
  const edit = (id: string, patch: Draft) => setDrafts((d) => ({ ...d, [id]: { ...d[id], ...patch } }));
  const changed = Object.keys(drafts).filter((k) => Object.keys(drafts[k]).length > 0);

  async function save() {
    setSaving(true);
    setMsg(null);
    let ok = 0;
    try {
      for (const id of changed) {
        await api(`/forms/records/${id}/${termId}`, { method: "PUT", body: JSON.stringify(drafts[id]) });
        ok++;
      }
      setMsg({ kind: "ok", text: `Saved ${ok} learner record(s).` });
      setDrafts({});
      records.reload();
    } catch (e) {
      setMsg({ kind: "error", text: `${errorMessage(e)}${ok > 0 ? ` (${ok} saved before this)` : ""}` });
    } finally {
      setSaving(false);
    }
  }

  const num = (s: string) => (s.trim() === "" ? null : Math.max(0, Math.floor(Number(s))));

  if (loading) return <p className="muted">Loading...</p>;
  if (streamOptions.length === 0) {
    return (
      <>
        <h2>Attendance and remarks</h2>
        <Empty>No classes to show. Class teachers are named under Classes and teachers.</Empty>
      </>
    );
  }

  return (
    <>
      <h2>Attendance and remarks</h2>
      <p className="muted">Days attended and the facilitator's remark for each learner. These print on the report form.</p>
      <div className="toolbar">
        <Field label="Term">
          <select value={termId} onChange={(e) => setTermId(e.target.value)}>
            {terms.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </Field>
        <ClassPicker value={cls} onChange={setCls} options={streamOptions} allowAll={false} />
      </div>

      {records.error && <Notice>{records.error}</Notice>}
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}

      {data && (
        <>
          <div className="toolbar between">
            <span className="muted">
              {data.stream.name} · {data.learners.length} learners
            </span>
            <button onClick={save} disabled={saving || changed.length === 0}>
              {saving ? "Saving..." : changed.length === 0 ? "No changes" : `Save ${changed.length} change(s)`}
            </button>
          </div>
          {data.learners.length === 0 ? (
            <Empty>No learners in this class.</Empty>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Learner</th>
                    <th style={{ width: 90 }}>Days open</th>
                    <th style={{ width: 90 }}>Days present</th>
                    <th>Facilitator's remark</th>
                    {data.canEditHeadRemark && <th>Headteacher's remark</th>}
                  </tr>
                </thead>
                <tbody>
                  {data.learners.map((l) => (
                    <tr key={l.studentId}>
                      <td>
                        {l.name}
                        <div className="muted small">{l.admissionNumber}</div>
                      </td>
                      <td>
                        <input type="number" min={0} max={366} value={val(l, "daysOpen") ?? ""} onChange={(e) => edit(l.studentId, { daysOpen: num(e.target.value) })} />
                      </td>
                      <td>
                        <input type="number" min={0} max={366} value={val(l, "daysPresent") ?? ""} onChange={(e) => edit(l.studentId, { daysPresent: num(e.target.value) })} />
                      </td>
                      <td>
                        <textarea
                          rows={2}
                          maxLength={600}
                          value={val(l, "classTeacherComment")}
                          placeholder="Leave empty to print the suggested remark"
                          onChange={(e) => edit(l.studentId, { classTeacherComment: e.target.value })}
                        />
                      </td>
                      {data.canEditHeadRemark && (
                        <td>
                          <textarea rows={2} maxLength={600} value={val(l, "headTeacherComment")} onChange={(e) => edit(l.studentId, { headTeacherComment: e.target.value })} />
                        </td>
                      )}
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
