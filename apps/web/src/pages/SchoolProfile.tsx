import { useEffect, useState } from "react";
import { Field, Notice } from "../components/ui";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { errorMessage, useFetch } from "../lib/hooks";
import { SCHOOL_TYPE_OPTIONS, schoolTypeLabel } from "../lib/schoolTypes";
import type { SchoolProfile as Profile, SchoolType } from "../lib/types";

const TEXT_FIELDS: { key: keyof Profile; label: string; hint?: string }[] = [
  { key: "name", label: "School name" },
  { key: "motto", label: "Motto" },
  { key: "address", label: "Postal address", hint: "For example P.O. Box 123-30100, Eldoret" },
  { key: "contactPhone", label: "Telephone" },
  { key: "contactEmail", label: "Email" },
  { key: "county", label: "County" },
  { key: "subCounty", label: "Sub-county" },
  { key: "principalName", label: "Headteacher / Principal" },
  { key: "nemisCode", label: "NEMIS code" },
  { key: "knecCode", label: "KNEC centre code" },
];

type Counts = Record<string, number | string>;

export function SchoolProfile() {
  const { user } = useAuth();
  const canEdit = ["SCHOOL_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL"].includes(user?.role ?? "");
  const profile = useFetch<{ school: Profile }>("/setup/school");
  const [form, setForm] = useState<Profile | null>(null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [applyType, setApplyType] = useState<SchoolType | "">("");
  const [applyResult, setApplyResult] = useState<Counts | null>(null);
  const [applying, setApplying] = useState(false);

  useEffect(() => {
    if (profile.data) {
      setForm(profile.data.school);
      setApplyType(profile.data.school.schoolType);
    }
  }, [profile.data]);

  if (profile.loading) return <p className="muted">Loading...</p>;
  if (profile.error) return <Notice>{profile.error}</Notice>;
  if (!form) return null;

  const set = (k: keyof Profile, v: string | number) => setForm({ ...form, [k]: v });

  async function save() {
    if (!form) return;
    setSaving(true);
    setMsg(null);
    // Empty strings become null so cleared fields really clear.
    const body: Record<string, unknown> = {};
    for (const f of TEXT_FIELDS) {
      const v = (form[f.key] as string | null) ?? "";
      body[f.key] = f.key === "name" ? v.trim() : v.trim() === "" ? null : v.trim();
    }
    body.category = form.category || null;
    body.genderIntake = form.genderIntake || null;
    body.residence = form.residence || null;
    body.passMark = Number(form.passMark);
    body.supportThreshold = Number(form.supportThreshold);
    try {
      await api("/setup/school", { method: "PUT", body: JSON.stringify(body) });
      setMsg({ kind: "ok", text: "School profile saved. It now appears on report forms." });
      profile.reload();
    } catch (e) {
      setMsg({ kind: "error", text: errorMessage(e) });
    } finally {
      setSaving(false);
    }
  }

  async function apply() {
    if (!applyType) return;
    setApplying(true);
    setApplyResult(null);
    setMsg(null);
    try {
      setApplyResult(await api<Counts>("/setup/apply-school-type", { method: "POST", body: JSON.stringify({ schoolType: applyType }) }));
      profile.reload();
    } catch (e) {
      setMsg({ kind: "error", text: errorMessage(e) });
    } finally {
      setApplying(false);
    }
  }

  return (
    <>
      <h2>School profile</h2>
      <p className="muted">
        {schoolTypeLabel(form.schoolType)} · code {form.code}. These details form the letterhead on report forms and analysis sheets.
      </p>
      {!canEdit && <Notice kind="info">Only the school administrator, principal or deputy can change these details.</Notice>}
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}

      <section className="panel">
        <h3>Letterhead and identity</h3>
        <div className="form-grid">
          {TEXT_FIELDS.map((f) => (
            <Field key={f.key} label={f.label}>
              <input value={(form[f.key] as string | null) ?? ""} disabled={!canEdit} placeholder={f.hint} maxLength={200} onChange={(e) => set(f.key, e.target.value)} />
            </Field>
          ))}
          <Field label="Category">
            <select value={form.category ?? ""} disabled={!canEdit} onChange={(e) => set("category", e.target.value)}>
              <option value="">Not set</option>
              <option value="PUBLIC">Public</option>
              <option value="PRIVATE">Private</option>
              <option value="SPONSORED">Sponsored</option>
            </select>
          </Field>
          <Field label="Learners admitted">
            <select value={form.genderIntake ?? ""} disabled={!canEdit} onChange={(e) => set("genderIntake", e.target.value)}>
              <option value="">Not set</option>
              <option value="MIXED">Boys and girls</option>
              <option value="BOYS">Boys only</option>
              <option value="GIRLS">Girls only</option>
            </select>
          </Field>
          <Field label="Residence">
            <select value={form.residence ?? ""} disabled={!canEdit} onChange={(e) => set("residence", e.target.value)}>
              <option value="">Not set</option>
              <option value="DAY">Day</option>
              <option value="BOARDING">Boarding</option>
              <option value="MIXED">Day and boarding</option>
            </select>
          </Field>
        </div>
      </section>

      <section className="panel">
        <h3>Academic thresholds</h3>
        <p className="muted small">Used for pass rates and for flagging learners who may need support.</p>
        <div className="form-grid">
          <Field label="Pass mark (%)">
            <input type="number" min={0} max={100} value={form.passMark} disabled={!canEdit} onChange={(e) => set("passMark", e.target.value)} />
          </Field>
          <Field label="Support threshold (%)">
            <input type="number" min={0} max={100} value={form.supportThreshold} disabled={!canEdit} onChange={(e) => set("supportThreshold", e.target.value)} />
          </Field>
        </div>
      </section>

      {canEdit && (
        <div className="toolbar">
          <button onClick={save} disabled={saving || !form.name.trim()}>
            {saving ? "Saving..." : "Save profile"}
          </button>
        </div>
      )}

      {canEdit && (
        <section className="panel">
          <h3>Apply school-type defaults</h3>
          <p className="muted small">
            Adds the class levels, learning areas and grade scales for a school type. It only adds what is missing and never deletes or changes
            existing marks, so it is safe to run again.
          </p>
          <div className="toolbar">
            <select value={applyType} onChange={(e) => setApplyType(e.target.value as SchoolType)}>
              {SCHOOL_TYPE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            <button className="ghost" onClick={apply} disabled={applying || !applyType}>
              {applying ? "Applying..." : "Apply defaults"}
            </button>
          </div>
          {applyResult && (
            <Notice kind="ok">
              Done.{" "}
              {Object.entries(applyResult)
                .filter(([k, v]) => typeof v === "number" && k !== "schoolType")
                .map(([k, v]) => `${v} ${k.replace(/([A-Z])/g, " $1").toLowerCase()}`)
                .join(", ")}
              .
            </Notice>
          )}
        </section>
      )}
    </>
  );
}
