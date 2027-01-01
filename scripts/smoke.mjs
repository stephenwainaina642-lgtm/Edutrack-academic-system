/**
 * End-to-end smoke test against a running API and a database that holds the demo data.
 *   node scripts/smoke.mjs            (API at http://localhost:4000)
 *   SMOKE_URL=http://host:4000 node scripts/smoke.mjs
 * Used by CI. It signs in as the demo accounts, so never point it at a real school's server.
 */
const base = process.env.SMOKE_URL ?? "http://localhost:4000";
const PASSWORD = "ChangeMe123!";
let failures = 0;

async function call(path, { method = "GET", token, body } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch { /* not JSON */ }
  return { status: res.status, json };
}

function check(name, ok, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  ${detail}`}`);
  if (!ok) failures += 1;
}

async function signIn(email) {
  const r = await call("/api/auth/login", { method: "POST", body: { email, password: PASSWORD } });
  check(`sign in as ${email}`, r.status === 200 && typeof r.json?.token === "string", `status ${r.status}`);
  return r.json?.token;
}

const health = await call("/api/health");
check("health", health.status === 200 && health.json?.ok === true, `status ${health.status}`);

const bad = await call("/api/auth/login", { method: "POST", body: { email: "principal@demo.local", password: "wrong-password" } });
check("wrong password is refused", bad.status === 401, `status ${bad.status}`);

const anon = await call("/api/students");
check("no token is refused", anon.status === 401, `status ${anon.status}`);

const principal = await signIn("principal@demo.local");
if (principal) {
  for (const path of ["/api/auth/me", "/api/dashboard", "/api/dashboard/overview", "/api/students", "/api/exams", "/api/setup/overview", "/api/notifications", "/api/fees/reminders/history", "/api/dashboard/checklist"]) {
    const r = await call(path, { token: principal });
    check(`principal GET ${path}`, r.status === 200, `status ${r.status} ${JSON.stringify(r.json)?.slice(0, 160)}`);
  }
  const platform = await call("/api/platform/schools", { token: principal });
  check("principal cannot open the platform console", platform.status === 403, `status ${platform.status}`);

  // Deleting a class: an empty one goes (with its empty stream), one that still holds learners is refused.
  const made = await call("/api/setup/class-levels", { method: "POST", token: principal, body: { name: "Smoke Class", order: 99 } });
  const madeId = made.json?.classLevel?.id;
  check("principal can add a class", made.status < 300 && typeof madeId === "string", `status ${made.status} ${JSON.stringify(made.json)?.slice(0, 160)}`);
  if (madeId) {
    const st = await call("/api/setup/streams", { method: "POST", token: principal, body: { classLevelId: madeId, name: "Smoke" } });
    check("principal can add a stream to it", st.status < 300, `status ${st.status}`);
    const del = await call(`/api/setup/class-levels/${madeId}`, { method: "DELETE", token: principal });
    check("an empty class can be deleted", del.status === 200, `status ${del.status} ${JSON.stringify(del.json)?.slice(0, 160)}`);
    const again = await call(`/api/setup/class-levels/${madeId}`, { method: "DELETE", token: principal });
    check("deleting it twice says not found", again.status === 404, `status ${again.status}`);
  }
  const overview = await call("/api/setup/overview", { token: principal });
  const busy = (overview.json?.classLevels ?? []).find((c) => c.name === "Form 1");
  if (busy) {
    const refused = await call(`/api/setup/class-levels/${busy.id}`, { method: "DELETE", token: principal });
    check("a class with learners, exams or fees is refused", refused.status === 409, `status ${refused.status} ${JSON.stringify(refused.json)?.slice(0, 160)}`);
  }
}

const teacher = await signIn("teacher@demo.local");
if (teacher) {
  const fees = await call("/api/fees/balances", { token: teacher });
  check("teacher cannot see fee balances", fees.status === 403, `status ${fees.status}`);
  const noDelete = await call("/api/setup/class-levels/anything", { method: "DELETE", token: teacher });
  check("teacher cannot delete a class", noDelete.status === 403, `status ${noDelete.status}`);
}

const superadmin = await signIn("superadmin@edutrack.local");
if (superadmin) {
  for (const path of ["/api/platform/schools", "/api/platform/overview"]) {
    const r = await call(path, { token: superadmin });
    check(`platform admin GET ${path}`, r.status === 200, `status ${r.status} ${JSON.stringify(r.json)?.slice(0, 160)}`);
  }
  // Onboard a school both ways, then sign in as the new administrator.
  const stamp = Date.now();
  const viaPassword = await call("/api/platform/schools", {
    method: "POST",
    token: superadmin,
    body: { name: `Smoke Test School ${stamp}`, curriculum: "CBC_CBE", schoolType: "JUNIOR", adminAccess: "PASSWORD", admin: { firstName: "Smoke", lastName: "Admin", email: `smoke${stamp}@example.test` } },
  });
  check("platform admin can onboard a school (temporary password)", viaPassword.status === 201 && !!viaPassword.json?.temporaryPassword, `status ${viaPassword.status} ${JSON.stringify(viaPassword.json)?.slice(0, 200)}`);
  if (viaPassword.json?.temporaryPassword) {
    const r = await call("/api/auth/login", { method: "POST", body: { email: `smoke${stamp}@example.test`, password: viaPassword.json.temporaryPassword } });
    check("new school administrator can sign in", r.status === 200 && r.json?.user?.role === "SCHOOL_ADMIN", `status ${r.status}`);
  }
  const viaLink = await call("/api/platform/schools", {
    method: "POST",
    token: superadmin,
    body: { name: `Smoke Link School ${stamp}`, curriculum: "CBC_CBE", schoolType: "PRIMARY", adminAccess: "LINK", admin: { firstName: "Link", lastName: "Admin", email: `link${stamp}@example.test` } },
  });
  check("platform admin can onboard a school (setup link)", viaLink.status === 201 && !!viaLink.json?.inviteToken && !viaLink.json?.inviteError, `status ${viaLink.status} ${JSON.stringify(viaLink.json)?.slice(0, 200)}`);
  const asPrincipal = principal ? await call("/api/platform/schools", { method: "POST", token: principal, body: { name: "x" } }) : null;
  if (asPrincipal) check("a principal cannot onboard a school", asPrincipal.status === 403, `status ${asPrincipal.status}`);

  const students = await call("/api/students", { token: superadmin });
  check("platform admin has no school data", students.status !== 200 || (Array.isArray(students.json) && students.json.length === 0), `status ${students.status}`);
}

// ---- Independent teachers --------------------------------------------------------------------
{
  const stamp = Date.now();
  const phone = `07${String(stamp).slice(-8)}`;
  const body = { firstName: "Solo", lastName: "Teacher", email: `solo${stamp}@example.test`, phone, password: "Sup3rSecret99", schoolType: "PRIMARY" };
  const made = await call("/api/public/teacher-signup", { method: "POST", body });
  check("an independent teacher can sign up", made.status === 201 && typeof made.json?.token === "string", `status ${made.status} ${JSON.stringify(made.json)?.slice(0, 200)}`);
  let solo = made.json?.token;
  if (solo) {
    const me = await call("/api/auth/me", { token: solo });
    check("independent teacher is signed in to a personal workspace", me.status === 200 && me.json?.user?.school?.accountType === "INDEPENDENT_TEACHER" && me.json?.user?.mustChangePassword === false, `status ${me.status} ${JSON.stringify(me.json)?.slice(0, 200)}`);
    const st = await call("/api/billing/status", { token: solo });
    check("independent teacher starts on a free trial", st.status === 200 && st.json?.state === "TRIAL" && st.json?.daysLeft > 0, `status ${st.status} ${JSON.stringify(st.json)?.slice(0, 200)}`);
    const cp = await call("/api/auth/change-password", { method: "POST", token: solo, body: { currentPassword: "Sup3rSecret99", newPassword: "An0therSecret77" } });
    check("changing the password hands back a fresh sign-in", cp.status === 200 && typeof cp.json?.token === "string", `status ${cp.status} ${JSON.stringify(cp.json)?.slice(0, 120)}`);
    const stale = await call("/api/auth/me", { token: solo });
    check("the old sign-in stops working after a password change", stale.status === 401, `status ${stale.status}`);
    if (cp.json?.token) {
      const fresh = await call("/api/auth/me", { token: cp.json.token });
      check("the new sign-in works", fresh.status === 200, `status ${fresh.status}`);
      solo = cp.json.token;
    }
    const pay = await call("/api/billing/pay", { method: "POST", token: solo, body: {} });
    check("paying is refused cleanly while M-Pesa is not configured", pay.status === 503, `status ${pay.status}`);
    for (const path of ["/api/students", "/api/exams", "/api/dashboard"]) {
      const r = await call(path, { token: solo });
      check(`independent teacher GET ${path}`, r.status === 200, `status ${r.status} ${JSON.stringify(r.json)?.slice(0, 160)}`);
    }
    const staff = await call("/api/setup/teachers", { method: "POST", token: solo, body: { email: `x${stamp}@example.test`, firstName: "A", lastName: "B" } });
    check("an independent teacher cannot add staff", staff.status === 403, `status ${staff.status}`);
    const invites = await call("/api/invites", { token: solo });
    check("an independent teacher has no invitations", invites.status === 403, `status ${invites.status}`);
    const fees = await call("/api/fees/balances", { token: solo });
    check("school-only modules are off for an independent teacher", fees.status === 403, `status ${fees.status}`);
    const school = await call("/api/platform/schools", { token: solo });
    check("an independent teacher cannot open the platform console", school.status === 403, `status ${school.status}`);
  }
  const again = await call("/api/public/teacher-signup", { method: "POST", body: { ...body, email: `other${stamp}@example.test` } });
  check("the same phone number cannot claim a second trial", again.status === 409, `status ${again.status}`);
  const weak = await call("/api/public/teacher-signup", { method: "POST", body: { ...body, email: `weak${stamp}@example.test`, phone: `07${String(stamp + 1).slice(-8)}`, password: "short" } });
  check("a weak password is refused at sign-up", weak.status === 400, `status ${weak.status}`);
  if (principal) {
    const r = await call("/api/billing/status", { token: principal });
    check("a school account has no subscription page", r.status === 404, `status ${r.status}`);
  }
  if (superadmin) {
    const list = await call("/api/platform/schools", { token: superadmin });
    const row = list.json?.schools?.find((x) => x.accountType === "INDEPENDENT_TEACHER");
    check("platform console lists independent teachers with their trial", !!row && row.subscription?.state === "TRIAL", `status ${list.status}`);
    if (row) {
      const g = await call(`/api/platform/schools/${row.id}/subscription/grant`, { method: "POST", token: superadmin, body: { days: 90 } });
      check("platform admin can add paid days", g.status === 200 && g.json?.state === "ACTIVE", `status ${g.status} ${JSON.stringify(g.json)?.slice(0, 160)}`);
    }
  }
  const hook = await call("/api/webhooks/mpesa/not-the-secret", { method: "POST", body: {} });
  check("the M-Pesa callback is switched off without a secret", hook.status === 404, `status ${hook.status}`);
}

console.log(failures === 0 ? "\nAll checks passed." : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
