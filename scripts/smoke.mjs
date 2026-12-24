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
}

const teacher = await signIn("teacher@demo.local");
if (teacher) {
  const fees = await call("/api/fees/balances", { token: teacher });
  check("teacher cannot see fee balances", fees.status === 403, `status ${fees.status}`);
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

console.log(failures === 0 ? "\nAll checks passed." : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
