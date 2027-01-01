import { useState } from "react";
import { api } from "../lib/api";
import { roleLabel, type Role } from "../lib/auth";
import { downloadCsv, safeFilename } from "../lib/download";
import { errorMessage } from "../lib/hooks";
import { parseCsv, toCsv, uploadProblem } from "../lib/marksImport";
import { STAFF_TEMPLATE, parseStaffTable, type StaffParse } from "../lib/staffImport";
import { inviteMessage, inviteUrl } from "./InviteLink";
import { Notice, plural } from "./ui";

interface BulkResult {
  row: number;
  name: string;
  email: string;
  ok: boolean;
  error?: string;
  token?: string;
  role?: Role;
  expiresAt?: string;
}
interface BulkResponse {
  created: number;
  failed: number;
  results: BulkResult[];
}

/** Invite a whole staff list from one Excel or CSV file. */
export function StaffImportPanel({ school, onDone }: { school: string; onDone: () => void }) {
  const [parsed, setParsed] = useState<StaffParse | null>(null);
  const [fileName, setFileName] = useState("");
  const [response, setResponse] = useState<BulkResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<number | null>(null);

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    setResponse(null);
    setParsed(null);
    const tooBig = uploadProblem(file.size);
    if (tooBig) {
      setError(tooBig);
      return;
    }
    try {
      let table: unknown[][];
      if (/\.xlsx$/i.test(file.name)) {
        const { default: readXlsxFile } = await import("read-excel-file");
        table = await readXlsxFile(file);
      } else if (/\.(csv|txt)$/i.test(file.name)) {
        table = parseCsv(await file.text());
      } else {
        setError("Please choose an .xlsx or .csv file.");
        return;
      }
      const tooMany = uploadProblem(0, table.length);
      if (tooMany) {
        setError(tooMany);
        return;
      }
      setFileName(file.name);
      setParsed(parseStaffTable(table));
    } catch {
      setError("That file could not be read. Save it as .xlsx or .csv and try again.");
    }
  }

  async function submit() {
    if (!parsed || parsed.rows.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api<BulkResponse>("/invites/bulk", { method: "POST", body: JSON.stringify({ rows: parsed.rows }) });
      setResponse(r);
      setParsed(null);
      onDone();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function copyMessage(r: BulkResult) {
    if (!r.token || !r.role || !r.expiresAt) return;
    try {
      await navigator.clipboard.writeText(inviteMessage(school, r.name.split(" ")[0] || r.name, r.role, r.token, r.expiresAt));
      setCopied(r.row);
    } catch {
      /* clipboard blocked: use the CSV download instead */
    }
  }

  function downloadLinks() {
    if (!response) return;
    const rows = response.results
      .filter((r) => r.ok && r.token)
      .map((r) => [r.name, r.email, r.role ? roleLabel(r.role) : "", inviteUrl(r.token!)]);
    downloadCsv(`${safeFilename(`${school} staff invitation links`)}.csv`, toCsv([["Name", "Email", "Role", "Link"], ...rows]));
  }

  const failed = response?.results.filter((r) => !r.ok) ?? [];
  const ready = response?.results.filter((r) => r.ok) ?? [];

  return (
    <section className="panel">
      <strong>Invite many people from a file</strong>
      <p className="small muted">
        Use an Excel or CSV file with First name, Last name, Email and Role (or one Name column). Leave Role empty to invite someone as a teacher.
      </p>
      <div className="toolbar" style={{ margin: 0 }}>
        <input type="file" accept=".xlsx,.csv,.txt" aria-label="Staff list file" onChange={(e) => void onFile(e.target.files?.[0])} />
        <button className="ghost" onClick={() => downloadCsv("EduTrack staff list template.csv", toCsv(STAFF_TEMPLATE))}>
          Download template
        </button>
      </div>

      {error && <Notice>{error}</Notice>}
      {parsed?.fileError && <Notice>{parsed.fileError}</Notice>}

      {parsed && !parsed.fileError && (
        <>
          <p>
            <strong>{fileName}</strong>: {plural(parsed.rows.length, "person", "people")} found.
            {parsed.defaultedRole && " There is no Role column, so everyone will be invited as a teacher."}
          </p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Role</th>
                </tr>
              </thead>
              <tbody>
                {parsed.rows.slice(0, 8).map((r, i) => (
                  <tr key={i}>
                    <td>{`${r.firstName} ${r.lastName}`.trim() || "–"}</td>
                    <td>{r.email || "–"}</td>
                    <td>{r.role || "Teacher"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {parsed.rows.length > 8 && <p className="small muted">Showing the first 8. Rows with a problem are listed after you create the invitations.</p>}
          <div className="toolbar" style={{ margin: 0 }}>
            <button onClick={() => void submit()} disabled={busy}>
              {busy ? "Creating invitations..." : `Create ${plural(parsed.rows.length, "invitation")}`}
            </button>
            <button className="ghost" onClick={() => setParsed(null)}>
              Cancel
            </button>
          </div>
        </>
      )}

      {response && (
        <>
          <Notice kind={response.created > 0 ? "ok" : "error"}>
            {response.created > 0 && <>Created {plural(response.created, "invitation")}. </>}
            {response.failed > 0 && (
              <>
                {plural(response.failed, "row")} {response.failed === 1 ? "needs" : "need"} attention.{" "}
              </>
            )}
            {response.created > 0 && "The links are shown only now, so copy or download them before you leave this page."}
          </Notice>
          {failed.length > 0 && (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Row</th>
                    <th>Person</th>
                    <th>Problem</th>
                  </tr>
                </thead>
                <tbody>
                  {failed.map((r) => (
                    <tr key={r.row}>
                      <td>{r.row}</td>
                      <td>
                        {r.name || "–"}
                        <div className="muted small">{r.email}</div>
                      </td>
                      <td className="late">{r.error}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {ready.length > 0 && (
            <>
              <div className="toolbar" style={{ margin: 0 }}>
                <button onClick={downloadLinks}>Download all links (CSV)</button>
              </div>
              <p className="small muted">The CSV holds one-time sign-up links. Share each link only with its owner and delete the file afterwards.</p>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Person</th>
                      <th>Role</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {ready.map((r) => (
                      <tr key={r.row}>
                        <td>
                          {r.name}
                          <div className="muted small">{r.email}</div>
                        </td>
                        <td>{r.role ? roleLabel(r.role) : ""}</td>
                        <td>
                          <button className="link" onClick={() => void copyMessage(r)}>
                            {copied === r.row ? "Message copied" : "Copy message"}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          <div className="toolbar" style={{ margin: 0 }}>
            <button className="ghost" onClick={() => setResponse(null)}>
              Done
            </button>
          </div>
        </>
      )}
    </section>
  );
}
