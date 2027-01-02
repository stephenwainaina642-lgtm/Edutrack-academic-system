# EduTrack

Secondary School Examination Analysis and Academic Management System supporting Kenya's 8-4-4/KCSE and CBC/CBE curricula.

## Stack

- **Web:** React, TypeScript, Vite (`apps/web`)
- **API:** Node.js, Express, TypeScript, Zod (`apps/api`)
- **Data:** PostgreSQL via Prisma (`apps/api/prisma/schema.prisma`)

## What is in the app

**Screens** (menu items depend on role)

- **Marks entry:** pick exam, subject and class; type scores with Enter to move down; mark learners Absent, Exempt or Not entered (never zero). Subjects split into papers and CATs show one column per paper and work out the total from the weightings. Import an Excel (.xlsx) or CSV file with a preview before saving, and download the sheet as a CSV template. For exams marked by level, the file can hold the level itself (EE1, ME2, ... or EE, ME on the 4-level scale) in a column called Level, P.L or P.I, as well as numbers; a level that is not on the exam's scale is reported by row instead of guessed. Teachers only see their assigned subjects and classes, and electives list only the learners who take them.
- **Results:** rankings with per-subject grades and positions, subject analysis (mean, range, pass rate, grade distribution, absent and missing counts), CSV export. KCSE shows positions and points; CBC/CBE shows achievement levels with no ranking.
- **Report cards and exports (PDF):** single learner, whole class in one file, and an exam summary with subject analysis.
- **Term reports:** combine several published exams of one term (for example CAT 1, mid-term and end-of-term) with weights you choose, giving a term mean, grade and position per learner, a CSV export and term report card PDFs. An exam a learner missed is left out and its weight shared among the rest, never counted as zero.
- **Academic record (PDF):** from the Students page, a learner's results across every published exam with a mean-score chart.
- **Guardian messages:** from Results, send published results to guardians by SMS or email after a preview, with a history of what was sent.
- **Insights:** average score per exam and per subject over time, and a list of learners who may need support (low mean, a drop since the previous exam, or several weak subjects).
- **Exams:** create exams, move them through the status workflow, and see per-subject submission progress.
- **Students:** add, search, remove (kept in past results) and bulk import from Excel/CSV.
- **Setup:** classes and streams, subjects and departments (compulsory or elective, with a screen for who takes each elective), staff accounts and teaching assignments, grading scales (boundaries, points, descriptors, rounding, ranking policy), and the academic calendar.
- **Teacher reports:** write, submit to the principal, approve or return with a note.

**Backend:** multi-school-ready PostgreSQL model, JWT auth with role-based access, audit log, and a tested grading engine (`apps/api/src/services/grading.ts`). Absent, exempt and missing marks are never treated as zero.

Seed data: a demo school, KCSE 12-point and CBE 4-level scales, a Form 1 East stream with 8 students, five subjects and an exam in marking.

## Getting started

```bash
docker compose up -d                       # PostgreSQL
cp apps/api/.env.example apps/api/.env     # then set JWT_SECRET
npm install
npm run db:migrate -w apps/api -- --name init
npm run db:seed
npm run dev:api                            # http://localhost:4000
npm run dev:web                            # http://localhost:5173
npm test
```

Demo logins (password `ChangeMe123!`): `principal@demo.local`, `examofficer@demo.local`, `teacher@demo.local`. Change these before any real deployment.

## Updating an existing install

Pull the latest code, then add the new tables and columns:

```bash
git pull
npm install
npm run db:migrate -w apps/api -- --name electives_papers_messaging
```

Subjects that were created before electives existed are treated as electives if "compulsory" was not ticked. If every learner in a class takes the subject (for example all of Form 1), open Setup, Subjects and choose **Make compulsory**. Exams that are already open keep their existing entries.

## Electives

A subject is either **compulsory** (everyone takes it) or an **elective**. For an elective, Setup, Subjects, **Who takes it** lets you tick the learners in each class. Opening an exam then creates entries only for learners who take the subject, marks sheets list only them, and learners who do not take it show as exempt in results instead of missing.

## Dashboards by role

Each role opens on a dashboard built from live data, and sees only figures it is allowed to see.

| Role | Dashboard |
| --- | --- |
| Administrator, principal, deputy | School totals, latest mean and pass rate, learners needing support, marking progress, exam workflow, class, learning-area and gender comparison, grade spread, trend over recent exams, reports to review |
| Director of studies, exam officer | The same performance and marking views; the director also reviews reports |
| Head of department | Performance and marking for the subjects in their department only. Set the department under Setup, Staff and teaching; until it is set they see every subject |
| Teacher | What they still have to enter, and results for their own classes and subjects |
| Registrar | Learners by class and gender, records missing a guardian phone, UPI or date of birth, recent admissions |

Exams with the same name in the same term (one per class) count as one sitting. Pass mark and support threshold come from the School profile. A learner with no mark is left out of averages, never counted as zero.

## KCSE mean grade (Form 1 to Form 4)

A school on the KCSE 12-point scale gets its mean grade the way KNEC works it out, from the **best seven subjects**:

- English, Kiswahili and Mathematics
- the best two sciences (Biology, Physics, Chemistry)
- the best humanity (History, Geography, CRE, IRE)
- the best of the subjects left over, from any group

Mean points are the total of those seven divided by seven, rounded to the nearest whole point for the grade (11.5 to 12 is an A, 10.5 up to 11.5 an A-, and so on). Learners are ranked on mean points, and on mean score only to break a tie.

- Each subject has a group (compulsory, science, humanity, applied or other), set under Setup, Subjects. New schools get the KCSE groups automatically. A school created earlier should press Apply defaults on the School profile page, which fills in groups that are still unset; until then, results show a warning instead of a misleading grade.
- A subject that is absent, exempt or missing is never counted as zero. If fewer than seven subjects can be counted, the mean is taken over the ones that can, and the grade shows a * so it is not mistaken for a full result.
- Results, term reports, report cards, the academic record and the CSV exports all use the rule. Subjects outside the best seven are shown faded, and report cards mark the counted ones with a *.
- Scales set to count all subjects (CBC/CBE, or a school's own scale) are unchanged.

## Remarks and attendance on report cards

The class teacher's remark, the principal's remark and the days present, saved under **Attendance and remarks**, print on exam report cards and term report cards. A learner with nothing saved gets a blank line to write on by hand. A long remark moves to a second page instead of being cut short.

## Exams for different classes

When creating an exam you can leave every class unticked for a school-wide exam, or tick the classes it is for.

- **Same format:** tick several classes and EduTrack makes one exam per class with the same subjects, maximum marks and papers. A class that does not offer a chosen learning area (for example PP1 and Integrated Science) simply leaves it out, and you are told which.
- **Different format:** make a separate exam for that class with its own subjects and maximums, for example Grade 4 out of 60 and Grade 8 out of 100.
- An exam for one class opens entries only for that class's learners, lists only that class on the marks page, and cannot be combined in a term report with an exam for another class.
- Existing exams stay school-wide.

## Papers and CATs

When creating an exam, choose **Split into papers / CATs** for a subject and give each a name, maximum and weighting. Example: Paper 1 out of 80 (weight 50) and CAT out of 30 (weight 50) on a subject out of 100: scores of 60 and 24 give 75% and 80%, averaged to 77.5 out of 100.

- The subject stays "not entered" until every paper has a score, but partial entry can be saved.
- If a learner missed every paper, mark them Absent. If they missed only some, enter 0 for the paper that should count as zero; the system does not decide that for you.

## Guardian messaging

Results can be sent to guardians from the Results page for **published** exams. You always see a preview first, and every message is logged. Until you add credentials, sending only records the messages (shown as "Recorded only").

**SMS** uses [Africa's Talking](https://africastalking.com). In `apps/api/.env` set `AT_USERNAME`, `AT_API_KEY` and optionally `AT_SENDER_ID`. Use `AT_USERNAME=sandbox` with a sandbox key to test without sending real messages.

**Email** uses any SMTP server. Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` and `MAIL_FROM`.

Guardian phone numbers are accepted as `07xx`, `01xx`, `+254...` or `254...`. Only send to the contacts the school holds for each learner, and only results the school has published. Follow the Kenya Data Protection Act: tell guardians how their contact details are used and give them a way to opt out.

## Onboarding schools (platform console)

EduTrack is multi-school. Each school's data is separate, and every request is checked against the signed-in user's school.

**1. Create a platform administrator** (the person who runs EduTrack, not tied to any school). On a real deployment, use this and skip `db:seed`:

```bash
SUPERADMIN_EMAIL=you@example.com SUPERADMIN_PASSWORD='a long password' npm run create-superadmin -w apps/api
```

The demo seed also creates `superadmin@edutrack.local` with a well-known password. Use it for development only.

**2. Sign in and open Platform.** Choose **Onboard a school**: school name, school type (Primary, Junior School, Basic Education PP1 to Grade 9, or Secondary 8-4-4), county, contact details and the first administrator. EduTrack creates the school with the classes, learning areas and departments for that school type (for example PP1 to Grade 6 for a primary school), the right grade scales and this year's three terms, then gives you a one-time **setup link** for the administrator (or, if you prefer, a temporary password). The administrator opens the link and chooses their own password, so no password is ever passed around.

**3. The school administrator** signs in, chooses their own password, and follows the **Get your school started** checklist on the overview: add streams, staff, assignments, learners, then the first exam. Staff accounts they create also get temporary passwords.

**Suspending a school** blocks everyone at that school immediately, including people already signed in. Reactivating restores access. **Reset password** is available per administrator under Admin access, and per staff member for a school administrator under Setup, Staff.

Notes:
- A sign-in email belongs to one school, so a person cannot hold accounts at two schools with the same email.
- After 10 failed sign-ins for one email from one address, further attempts are blocked for up to 15 minutes. This count is held in memory, so use a shared store if you run more than one API server.
- Default term dates are typical for Kenya and differ each year, so the school adjusts them in Setup.

## Basic education (PP1 to Grade 9)

Choose the school type when onboarding. Existing schools can open **School profile** and press **Apply defaults** to add what is missing; nothing is deleted.

- **Learning areas by stage.** Pre-primary, lower primary (Grades 1 to 3), upper primary (Grades 4 to 6) and junior school (Grades 7 to 9) each get their own learning areas. Under **Classes and teachers** you can change which areas a class offers.
- **Performance levels.** Primary schools get the 4-level scale (EE, ME, AE, BE) and an 8-level scale (EE1 to BE2, points 8 to 1). Early-years subjects can be marked by level: the teacher picks EE, ME, AE or BE and EduTrack stores the middle of that band.
- **Report forms.** Report forms show mid-term and end-term percentages and levels side by side, with a remark for each learning area, the overall level, attendance, and the facilitator's and headteacher's remarks. One page per learner. Class teachers enter attendance and remarks under **Attendance and remarks**; until they do, a suggested remark is printed and marked as a suggestion.
- **Class analysis.** Ranked learning areas, gender analysis (overall and per area, against the class average) and the performance-level distribution by gender, as a PDF, CSV and an Excel workbook with the same sheets schools already keep (Results, Subject Analysis, Gender Analysis, PL Distribution and PL Key). Absent learners show ABS and exempt subjects EX; neither is counted as zero.
- **Finding exams.** The exam list can be filtered by class, term and status.
- **Absent is not zero.** A learner who did not sit an exam is left out of that average rather than counted as 0. Schools that average zeros will see different means.
- **Learner details.** Admission number, UPI (NEMIS), date of birth, guardian name and day or boarding, in the add form and the CSV/Excel import.
- **Pass mark and support threshold** are set per school under School profile (default 50 and 40).
- **Year-end promotion.** Preview first, tick learners who repeat, then confirm. Learners keep their stream, and the last class graduates and becomes inactive with results kept.

## Inviting staff

School administrators and principals open **Staff and invitations**, enter a person's name, email and role, and copy the link (or send it by WhatsApp or email from the same screen). The person opens it, chooses a password and lands in the system seeing only what their role allows.

- A link works once and expires after 7 days. Only a hash of its secret is stored.
- Issuing a new link for the same email cancels the old one. Lost or expired links are replaced with **New link**.
- A deputy cannot invite a principal or administrator.
- The platform administrator can send a setup link to a school's administrator from **Manage** on the Platform page.
- Your hosting must serve `index.html` for unknown paths so `/accept-invite` opens the app.
- Teachers are given their classes and learning areas afterwards under **Classes and teachers**.

## Roles

| Role | Can do |
| --- | --- |
| Super admin | Onboard and suspend schools; no access to a school's learners |
| School admin / Principal / Deputy | Everything in their school: setup, staff, classes, promotion, exams, results, report review. A deputy cannot create admin or principal accounts |
| Director of studies | Exams, marks, results, analysis, report review |
| Exam officer | Create exams, move them through the workflow, enter marks, manage learners |
| Registrar | Learner records and imports |
| HOD | See and enter marks, results and analysis, submit reports |
| Teacher | Enter marks and see results only for assigned classes and learning areas, plus classes they are class teacher of; submit reports |

Menus show only what a role can use, and the server enforces the same rules.

## Exam status workflow

`DRAFT` → `OPEN` → `MARKING` → `VALIDATED` → `PUBLISHED` → `CLOSED`. Marks can only be changed while an exam is `OPEN` or `MARKING`, and an exam cannot be validated while marks are still missing.

## Notes on how it behaves

- Opening an exam creates an empty entry for every active learner in every subject of the exam. For subjects a learner does not take (electives), the teacher marks them **Exempt** so they are not counted.
- An exam cannot be validated while any mark is still "Not entered".
- Ranks are computed within the learners you are viewing (a class, or all classes). Pick a class for a class position.
- "At or above 50%" is used as the pass line in summaries.
- Teachers see learners, results and insights only for classes they are assigned to.
- Report card remarks are automatic summaries from the mean score; teachers and the principal add their own remarks by hand on the printed card.

## Security notes

- Generated PDFs carry no library name or version, author or software details, and no hidden marks. The server does not advertise its framework.
- Do not run `db:seed` in production: it refuses unless `ALLOW_DEMO_SEED=yes`. The demo accounts share a public password.
- Source maps are not published by the production build.

## Roadmap

1. Delivery receipts for SMS and a guardian opt-out list
2. Notifications screen
3. Optional AI-assisted insights, read-only over authorised data and never changing marks
4. Self-service school sign-up, billing and plans
5. Staff import from Excel and a per-school audit log screen

## Platform dashboard and modules

Signed in as the platform administrator, **Platform overview** shows every school: schools active this week, learners and staff, schools that need attention (suspended, never signed in, no learners, gone quiet), schools joined per month and recent activity.

Open **Manage** on a school to switch optional modules on or off: analysis and insights, report cards and report forms, term reports, attendance and remarks, teacher reports, guardian messages and year-end promotion. Learners, examinations, marks entry, results, staff and setup are always on. A module that is off disappears from the school's menu and the server refuses its API calls. Existing schools keep everything on. The change is stored in `School.disabledModules`, so it needs the `platform_modules` migration.

## School assistant (AI)

A **School assistant** page lets school leadership (administrator, principal, deputy, director of studies, examination officer) ask about their own school in plain language: a briefing on the latest results, learners who need support, girls and boys by class, which subjects to focus on, marking progress. It explains what it finds and suggests what to do.

- **Read-only and school-bound.** It answers through a fixed set of read-only data tools. The school comes from the signed-in account, never from the question, so one school cannot reach another's data. It cannot change marks, learners or settings. Text found in the data is treated as data, not as instructions.
- **Needs a key.** Set `ANTHROPIC_API_KEY` in `apps/api/.env` (and optionally `ASSISTANT_MODEL`). Without it the page says the assistant is not switched on yet. Questions go to Anthropic's API; only the data the tools return for that question is sent.
- **Controlled and recorded.** It is a platform module (`assistant`), so it can be switched off per school. Each person is limited to 20 questions in 10 minutes. Each question is written to the audit log (the question text and which lookups ran, not the answer). Conversations are not stored.

## Timetable

Open **Timetable** in the School menu. A school first adds its day (the standard nine lessons with a break and lunch, or its own times) under the School day tab. Lessons are placed per class by clicking a cell and choosing a subject and teacher; the choices come from the teachers assigned to that class under Classes and teachers. The server refuses any placement that would put a class or a teacher in two places at once. **Fill the timetable automatically** previews and then places lessons for one class or all classes without moving anything already placed, and lists what could not fit. Teachers open **My timetable**; leadership and the academic office manage it. It is the `timetable` module, so the platform can switch it off per school.

Database: this adds the timetable, fees and boarding tables in one migration (`npm run db:migrate -w apps/api -- --name timetable_fees_boarding`).

## School fees

Open **School fees** in the School menu (leadership and the registrar). Set the term's fees under **Fee structure** (per class level, charged to everyone, boarders only or day scholars only, or copy last term's). Record a payment on **Learner account**: cash, M-Pesa, bank or cheque. Non-cash payments need a reference, and the same reference cannot be recorded twice. Each payment gets a numbered receipt (`RCP-2026-00001`) that downloads as a PDF. Mistakes are never deleted: leadership voids a payment with a reason, and it stays on the account. Waivers and bursaries are recorded as adjustments with a reason. Balances carry arrears from earlier terms, **Balances** lists who owes with guardian phone numbers and exports to CSV, and any learner's **Statement PDF** shows every term. All amounts are whole shillings, so nothing is rounded. Boarder status comes from the learner's residence. It is the `fees` module, so the platform can switch it off per school.

## Boarding

Open **Boarding** in the School menu (leadership and the registrar). Mark learners as Boarding on the Learners page, add dormitories (for boys, girls or mixed, with a number of beds), then place each boarder on the **Boarders** tab. The server keeps boys and girls apart, refuses a full or closed dormitory, refuses day scholars, and refuses a bed number that is already taken. Moving a learner ends their old placement and starts a new one. **Exeats** run through a request, approval by leadership, marked as left, and marked as returned, and learners who are out past their return time are flagged late on the overview. It is the `boarding` module, so the platform can switch it off per school.

## Notifications, SMS delivery reports and opt-outs

- **Bell:** everyone signed in to a school sees a bell with their unread count. **Notifications** lists them; clicking one marks it read and opens the page it is about. Leadership are told when a teacher report is submitted or an exeat is requested, and authors when their report is reviewed.
- **Delivery reports:** results SMS go through Africa's Talking. When the phone network answers, the message history changes from "Sent, waiting for the network" to "Delivered" or "Not delivered" (with the network's reason on hover). To switch this on, set `AT_WEBHOOK_SECRET` to a long random string and give Africa's Talking the callback `https://YOUR-API-HOST/api/webhooks/sms-delivery/<that string>`. With no secret set the callback does not exist. Email has no network report, so it stays "Sent".
- **Opt-outs:** under Message guardians, leadership can add numbers that must never receive SMS. They are skipped when results are sent and listed as skipped in the preview.

## Staff import

On **Staff and invitations**, **Invite many people from a file** takes an Excel (.xlsx) or CSV file with First name, Last name, Email and Role columns (or one Name column). Role can be written the way schools write it ("Head of Department", "HOD", "Deputy Headteacher", "Exam officer"); an empty Role means a teacher, and anything unrecognised is reported rather than guessed. Up to 200 people at a time. Each row is checked on its own, so a bad row never blocks the others, and each person gets a one-time link exactly as with a single invitation. The links are shown once and can be downloaded as a CSV; treat that file as confidential. The same rules apply as for single invitations: a deputy cannot invite a principal or administrator, and an email that already has an account is refused.

## Bursar role

A **Bursar** can be invited like any other staff member (single invitation, staff import, or Setup). They see only the dashboard, the timetable and **School fees**. They can record payments and print receipts and statements, see every balance, and keep the fee structure. They cannot record waivers or bursaries, and cannot cancel a receipt: both stay with leadership, so the person who takes the money cannot undo it. Their dashboard shows the current term's fees expected, collected and outstanding, what came in over the last seven days, and the largest balances. The bursar has no access to marks, results, learner records or teacher reports. Registrars keep their existing fee access.

## Fee reminders

On **School fees**, the **Reminders** tab sends an SMS to the guardians of learners who owe fees, for the chosen term and optionally one class. Set the smallest balance worth chasing, how many days to wait before reminding the same guardian again (7 by default), and a short line on how to pay, such as the paybill number. **Preview** shows how many will be sent, a sample message, how many texts each one costs, and who is skipped and why. Nothing is sent until you confirm. A learner is skipped if they owe nothing, the guardian has no valid Kenyan mobile number, the number is on the opt-out list, or they were reminded within the waiting period. Only one send runs at a time per school, up to 500 per send. Reminders appear in their own history with delivery results, and never in the results-message history that academic staff see. Reminders need both the School fees and Guardian messages modules, and they use the same Africa's Talking settings as results messages; without credentials they are recorded but not delivered.

## Deploying

See [DEPLOYMENT.md](DEPLOYMENT.md): Render (click-through, recommended to start) or your own server with Docker, automatic HTTPS and nightly backups. A GitHub Actions check (`.github/workflows/ci.yml`) runs the type check, the tests, a web build, and a real-database sign-in test on every push.

## Schemes of work and lesson plans

Open **Lesson plans** in the Learners menu. A teacher writes a **scheme of work** for a term (one line per lesson: strand, sub-strand, learning outcomes, inquiry questions, experiences, resources, assessment, remarks) and **lesson plans** for single lessons. Select lines of a saved scheme and choose **Make lesson plans** to start each plan with what the scheme says. Headings follow the KICD CBC wording for CBC classes and the topic and objective wording for Form 1 to 4. Both print as a PDF. A teacher can plan only for the classes and learning areas assigned to them and sees only their own documents; the principal, deputies and director of studies can read everyone's, and the principal and deputies can also correct or delete them. Deleting a class removes its schemes and lesson plans. It is the `lesson_plans` module, included in Standard, Premium, Solo and Pro but not Starter.

## Plans

Every account is on a plan, which is a fixed bundle of the optional modules. Learners, examinations, marks entry, results, staff and setup are core and come with every plan.

| Audience | Plan | Adds |
| --- | --- | --- |
| School | Starter | Report cards, attendance and remarks, year-end promotion |
| School | Standard | Analysis, term reports, teacher reports, timetable, lesson plans, results to guardians |
| School | Premium | Fees, boarding, the school assistant (everything) |
| Teacher | Solo | Analysis, report cards, term reports, attendance and remarks, promotion, lesson plans |
| Teacher | Pro | The assistant and results to guardians |

The platform administrator picks a plan when onboarding a school, and can change it under **Manage** in the console; changing a plan sets the modules to exactly what it includes, and adjusting modules by hand afterwards shows as "Customised". Schools and teachers see what they have and what they lack under **Your plan**. Independent teachers start on Solo. The plans are defined in `apps/api/src/services/plans.ts`. Prices are not kept in the code.
