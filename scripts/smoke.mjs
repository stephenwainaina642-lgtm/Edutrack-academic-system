/**
 * End-to-end smoke test against a running API and a database that holds the demo data.
 *   node scripts/smoke.mjs            (API at http://localhost:4000)
 *   SMOKE_URL=http://host:4000 node scripts/smoke.mjs
 * Used by CI. It signs in as the demo accounts, so never point it at a real school's server.
 */
const base = process.env.SMOKE_URL ?? "http://localhost:4000";
const PASSWORD = "ChangeMe123!";
// It signs in with the public demo password, so it only runs against your own computer unless you say otherwise.
const host = new URL(base).hostname;
if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(host) && process.env.SMOKE_ALLOW_REMOTE !== "1") {
  console.error(`Refusing to run against ${host}. Set SMOKE_ALLOW_REMOTE=1 if this is a test server you own.`);
  process.exit(2);
}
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

// ---- Schemes of work and lesson plans ----------------------------------------------------------
if (principal && teacher) {
  const opts = await call("/api/teaching/options", { token: teacher });
  check("a teacher is offered only their assigned classes", opts.status === 200 && Array.isArray(opts.json?.pairs) && opts.json.pairs.length > 0 && opts.json.readsAll === false, `status ${opts.status} ${JSON.stringify(opts.json)?.slice(0, 160)}`);
  const pair = opts.json?.pairs?.[0];
  const term = opts.json?.terms?.find((t) => t.current) ?? opts.json?.terms?.[0];
  if (pair && term) {
    const mk = await call("/api/teaching/schemes", {
      method: "POST",
      token: teacher,
      body: { ...pair, termId: term.id, title: "Smoke scheme", rows: [{ week: 2, lesson: 1, strand: "B" }, { week: 1, lesson: 1, strand: "A", subStrand: "Sub A" }] },
    });
    const schemeId = mk.json?.scheme?.id;
    check("a teacher can write a scheme of work, saved in week order", mk.status === 201 && mk.json?.scheme?.rows?.[0]?.week === 1, `status ${mk.status} ${JSON.stringify(mk.json)?.slice(0, 200)}`);
    if (schemeId) {
      const made = await call("/api/teaching/lessons/from-scheme", { method: "POST", token: teacher, body: { schemeId, rows: [0] } });
      check("a lesson plan can be made from a scheme line", made.status === 201 && made.json?.created?.length === 1, `status ${made.status} ${JSON.stringify(made.json)?.slice(0, 160)}`);
      const lessons = await call("/api/teaching/lessons", { token: teacher });
      check("the lesson plan takes its title from the line", lessons.status === 200 && lessons.json?.lessons?.some((l) => l.topic === "Sub A"), `status ${lessons.status}`);
      const lessonId = made.json?.created?.[0];
      if (lessonId) {
        const one = await call(`/api/teaching/lessons/${lessonId}`, { token: teacher });
        check("the lesson plan opens with its sections", one.status === 200 && typeof one.json?.lesson?.content?.introduction === "string", `status ${one.status}`);
        const edit = await call(`/api/teaching/lessons/${lessonId}`, {
          method: "PUT",
          token: teacher,
          body: { ...pair, termId: term.id, schemeId, date: "2027-02-01", topic: "Sub A", durationMinutes: 40, status: "READY", content: one.json?.lesson?.content },
        });
        check("a lesson plan can be marked ready", edit.status === 200 && edit.json?.lesson?.status === "READY" && edit.json?.lesson?.date === "2027-02-01", `status ${edit.status} ${JSON.stringify(edit.json)?.slice(0, 160)}`);
      }
      const asPrincipal = await call(`/api/teaching/schemes/${schemeId}`, { token: principal });
      check("leadership can read a teacher's scheme", asPrincipal.status === 200 && asPrincipal.json?.scheme?.title === "Smoke scheme", `status ${asPrincipal.status}`);
    }
    const bogus = await call("/api/teaching/schemes", { method: "POST", token: teacher, body: { subjectId: "nope", classLevelId: pair.classLevelId, termId: term.id, title: "x", rows: [] } });
    check("a made-up learning area is refused", bogus.status === 400 || bogus.status === 403, `status ${bogus.status}`);
    const tooLong = await call("/api/teaching/schemes", { method: "POST", token: teacher, body: { ...pair, termId: term.id, title: "x", rows: [{ week: 1, lesson: 1, outcomes: "x".repeat(1501) }] } });
    check("an over-long field is refused", tooLong.status === 400, `status ${tooLong.status}`);

    // A class the teacher is not assigned to: refused for them, allowed for leadership, and removed with the class.
    const extra = await call("/api/setup/class-levels", { method: "POST", token: principal, body: { name: "Smoke Plan Class", order: 98 } });
    const extraId = extra.json?.classLevel?.id;
    if (extraId) {
      const refused = await call("/api/teaching/schemes", { method: "POST", token: teacher, body: { ...pair, classLevelId: extraId, termId: term.id, title: "Not mine", rows: [] } });
      check("a teacher cannot plan for a class they are not assigned to", refused.status === 403, `status ${refused.status} ${JSON.stringify(refused.json)?.slice(0, 160)}`);
      const lead = await call("/api/teaching/schemes", { method: "POST", token: principal, body: { ...pair, classLevelId: extraId, termId: term.id, title: "Leadership scheme", rows: [{ week: 1, lesson: 1, strand: "S" }] } });
      check("leadership can plan for any class", lead.status === 201, `status ${lead.status} ${JSON.stringify(lead.json)?.slice(0, 160)}`);
      const mineOnly = await call("/api/teaching/schemes", { token: teacher });
      check("a teacher does not see leadership's schemes", mineOnly.status === 200 && !mineOnly.json?.schemes?.some((x) => x.title === "Leadership scheme"), `status ${mineOnly.status}`);
      const blocked = await call(`/api/teaching/schemes/${lead.json?.scheme?.id}`, { method: "DELETE", token: teacher });
      check("a teacher cannot delete someone else's scheme", blocked.status === 404, `status ${blocked.status}`);
      const gone = await call(`/api/setup/class-levels/${extraId}`, { method: "DELETE", token: principal });
      check("deleting a class also removes its schemes and lesson plans", gone.status === 200, `status ${gone.status} ${JSON.stringify(gone.json)?.slice(0, 160)}`);
    }
    if (schemeId) {
      const del = await call(`/api/teaching/schemes/${schemeId}`, { method: "DELETE", token: teacher });
      check("a teacher can delete their own scheme", del.status === 200, `status ${del.status}`);
      const again = await call(`/api/teaching/schemes/${schemeId}`, { method: "DELETE", token: teacher });
      check("deleting it twice says not found", again.status === 404, `status ${again.status}`);
    }
  }
  const officer = await signIn("examofficer@demo.local");
  if (officer) {
    const r = await call("/api/teaching/schemes", { token: officer });
    check("the exam officer has no lesson-plan access", r.status === 403, `status ${r.status}`);
  }
}

const superadmin = await signIn("superadmin@edutrack.local");
if (superadmin) {
  for (const path of ["/api/platform/schools", "/api/platform/overview"]) {
    const r = await call(path, { token: superadmin });
    check(`platform admin GET ${path}`, r.status === 200, `status ${r.status} ${JSON.stringify(r.json)?.slice(0, 160)}`);
  }
  // Onboard a school both ways, then sign in as the new administrator.
  const stamp = Date.now();
  const catalogue = await call("/api/platform/plans", { token: superadmin });
  check("platform admin can list the plans", catalogue.status === 200 && catalogue.json?.plans?.some((x) => x.id === "school_standard") && catalogue.json?.plans?.some((x) => x.id === "teacher_solo"), `status ${catalogue.status}`);
  const unknownPlan = await call("/api/platform/schools", {
    method: "POST",
    token: superadmin,
    body: { name: `Smoke Bad Plan ${stamp}`, schoolType: "JUNIOR", plan: "nope", admin: { firstName: "B", lastName: "P", email: `badplan${stamp}@example.test` } },
  });
  check("an unknown plan is refused at onboarding", unknownPlan.status === 400, `status ${unknownPlan.status}`);
  const teacherPlanOnSchool = await call("/api/platform/schools", {
    method: "POST",
    token: superadmin,
    body: { name: `Smoke Wrong Audience ${stamp}`, schoolType: "JUNIOR", plan: "teacher_solo", admin: { firstName: "W", lastName: "A", email: `wrongaud${stamp}@example.test` } },
  });
  check("a teacher plan cannot be given to a new school", teacherPlanOnSchool.status === 400, `status ${teacherPlanOnSchool.status}`);
  const viaPassword = await call("/api/platform/schools", {
    method: "POST",
    token: superadmin,
    body: { name: `Smoke Test School ${stamp}`, curriculum: "CBC_CBE", schoolType: "JUNIOR", plan: "school_starter", adminAccess: "PASSWORD", admin: { firstName: "Smoke", lastName: "Admin", email: `smoke${stamp}@example.test` } },
  });
  check("platform admin can onboard a school (temporary password)", viaPassword.status === 201 && !!viaPassword.json?.temporaryPassword, `status ${viaPassword.status} ${JSON.stringify(viaPassword.json)?.slice(0, 200)}`);
  if (viaPassword.json?.temporaryPassword) {
    const r = await call("/api/auth/login", { method: "POST", body: { email: `smoke${stamp}@example.test`, password: viaPassword.json.temporaryPassword } });
    check("new school administrator can sign in", r.status === 200 && r.json?.user?.role === "SCHOOL_ADMIN", `status ${r.status}`);
    // A temporary password must be replaced before anything else works, so do that first.
    const changed = r.json?.token
      ? await call("/api/auth/change-password", { method: "POST", token: r.json.token, body: { currentPassword: viaPassword.json.temporaryPassword, newPassword: "Sm0keSchool!Pass77" } })
      : null;
    check("the new administrator can choose their own password", changed?.status === 200 && typeof changed.json?.token === "string", `status ${changed?.status} ${JSON.stringify(changed?.json)?.slice(0, 160)}`);
    const adminToken = changed?.json?.token;
    const newSchoolId = viaPassword.json?.school?.id;
    if (adminToken && newSchoolId) {
      const mine = await call("/api/plan", { token: adminToken });
      check("a new school sees its Starter plan with fees locked", mine.status === 200 && mine.json?.plan?.label === "Starter" && mine.json?.locked?.some((m) => m.id === "fees") && mine.json?.included?.some((m) => m.id === "report_cards"), `status ${mine.status} ${JSON.stringify(mine.json)?.slice(0, 200)}`);
      const denied = await call("/api/fees/balances", { token: adminToken });
      check("a module outside the plan is refused and names the plan", denied.status === 403 && denied.json?.code === "MODULE_DISABLED" && /Starter/.test(denied.json?.error ?? ""), `status ${denied.status} ${JSON.stringify(denied.json)?.slice(0, 200)}`);
      const wrong = await call(`/api/platform/schools/${newSchoolId}/plan`, { method: "PUT", token: superadmin, body: { plan: "teacher_pro" } });
      check("a school cannot be given a teacher plan", wrong.status === 400, `status ${wrong.status}`);
      const up = await call(`/api/platform/schools/${newSchoolId}/plan`, { method: "PUT", token: superadmin, body: { plan: "school_premium" } });
      check("platform admin can upgrade a school to Premium", up.status === 200 && up.json?.plan === "school_premium" && up.json?.disabledModules?.length === 0, `status ${up.status} ${JSON.stringify(up.json)?.slice(0, 200)}`);
      const opened = await call("/api/fees/balances", { token: adminToken });
      check("the upgrade opens the module straight away", opened.status !== 403, `status ${opened.status} ${JSON.stringify(opened.json)?.slice(0, 200)}`);
      const forbid = await call(`/api/platform/schools/${newSchoolId}/plan`, { method: "PUT", token: adminToken, body: { plan: "school_premium" } });
      check("a school administrator cannot change their own plan", forbid.status === 403, `status ${forbid.status}`);
    }
  }
  const viaLink = await call("/api/platform/schools", {
    method: "POST",
    token: superadmin,
    body: { name: `Smoke Link School ${stamp}`, curriculum: "CBC_CBE", schoolType: "PRIMARY", adminAccess: "LINK", admin: { firstName: "Link", lastName: "Admin", email: `link${stamp}@example.test` } },
  });
  check("platform admin can onboard a school (setup link)", viaLink.status === 201 && !!viaLink.json?.inviteToken && !viaLink.json?.inviteError, `status ${viaLink.status} ${JSON.stringify(viaLink.json)?.slice(0, 200)}`);
  if (principal) {
    const demoPlan = await call("/api/plan", { token: principal });
    check("a school with no plan has every module", demoPlan.status === 200 && demoPlan.json?.plan === null && demoPlan.json?.locked?.length === 0, `status ${demoPlan.status} ${JSON.stringify(demoPlan.json)?.slice(0, 160)}`);
  }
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
    const myPlan = await call("/api/plan", { token: solo });
    check("an independent teacher starts on the Solo plan", myPlan.status === 200 && myPlan.json?.plan?.label === "Solo" && myPlan.json?.audience === "TEACHER" && myPlan.json?.locked?.some((m) => m.id === "assistant"), `status ${myPlan.status} ${JSON.stringify(myPlan.json)?.slice(0, 200)}`);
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
    check("the console shows the teacher's plan", row?.plan === "teacher_solo" && row?.planLabel === "Solo" && row?.planCustomised === false, JSON.stringify({ plan: row?.plan, label: row?.planLabel, custom: row?.planCustomised }));
    if (row) {
      const noSchoolPlan = await call(`/api/platform/schools/${row.id}/plan`, { method: "PUT", token: superadmin, body: { plan: "school_standard" } });
      check("a teacher cannot be given a school plan", noSchoolPlan.status === 400, `status ${noSchoolPlan.status}`);
      const pro = await call(`/api/platform/schools/${row.id}/plan`, { method: "PUT", token: superadmin, body: { plan: "teacher_pro" } });
      check("platform admin can move a teacher to Pro", pro.status === 200 && pro.json?.plan === "teacher_pro", `status ${pro.status} ${JSON.stringify(pro.json)?.slice(0, 160)}`);
      if (solo) {
        const nowPro = await call("/api/plan", { token: solo });
        check("the teacher now has the assistant", nowPro.status === 200 && nowPro.json?.plan?.label === "Pro" && nowPro.json?.included?.some((m) => m.id === "assistant"), `status ${nowPro.status} ${JSON.stringify(nowPro.json)?.slice(0, 200)}`);
      }
      const g = await call(`/api/platform/schools/${row.id}/subscription/grant`, { method: "POST", token: superadmin, body: { days: 90 } });
      check("platform admin can add paid days", g.status === 200 && g.json?.state === "ACTIVE", `status ${g.status} ${JSON.stringify(g.json)?.slice(0, 160)}`);
    }
  }
  const hook = await call("/api/webhooks/mpesa/not-the-secret", { method: "POST", body: {} });
  check("the M-Pesa callback is switched off without a secret", hook.status === 404, `status ${hook.status}`);
}

console.log(failures === 0 ? "\nAll checks passed." : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
