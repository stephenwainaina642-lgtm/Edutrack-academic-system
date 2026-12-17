# EduTrack

Secondary School Examination Analysis and Academic Management System supporting Kenya's 8-4-4/KCSE and CBC/CBE curricula.

## Stack

- **Web:** React, TypeScript, Vite (`apps/web`)
- **API:** Node.js, Express, TypeScript, Zod (`apps/api`)
- **Data:** PostgreSQL via Prisma (`apps/api/prisma/schema.prisma`)

## What is in the app

**Screens** (menu items depend on role)

- **Marks entry:** pick exam, subject and class; type scores with Enter to move down; mark learners Absent, Exempt or Not entered (never zero). Import an Excel (.xlsx) or CSV file with a preview before saving, and download the sheet as a CSV template. Teachers only see their assigned subjects and classes.
- **Results:** rankings with per-subject grades and positions, subject analysis (mean, range, pass rate, grade distribution, absent and missing counts), CSV export. KCSE shows positions and points; CBC/CBE shows achievement levels with no ranking.
- **Report cards and exports (PDF):** single learner, whole class in one file, and an exam summary with subject analysis.
- **Insights:** average score per exam and per subject over time, and a list of learners who may need support (low mean, a drop since the previous exam, or several weak subjects).
- **Exams:** create exams, move them through the status workflow, and see per-subject submission progress.
- **Students:** add, search, remove (kept in past results) and bulk import from Excel/CSV.
- **Setup:** classes and streams, subjects and departments, staff accounts and teaching assignments, grading scales (boundaries, points, descriptors, rounding, ranking policy), and the academic calendar.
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

## Roles

| Role | Can do |
| --- | --- |
| Super admin | Everything, across schools |
| School admin / Principal | Manage students and exams, review teacher reports |
| Exam officer | Create exams, move them through the status workflow, enter marks |
| HOD | Departmental oversight, submit reports |
| Teacher | Enter marks for assigned class and subject only, submit reports |

## Exam status workflow

`DRAFT` → `OPEN` → `MARKING` → `VALIDATED` → `PUBLISHED` → `CLOSED`. Marks can only be changed while an exam is `OPEN` or `MARKING`, and an exam cannot be validated while marks are still missing.

## Notes on how it behaves

- Opening an exam creates an empty entry for every active learner in every subject of the exam. For subjects a learner does not take (electives), the teacher marks them **Exempt** so they are not counted.
- An exam cannot be validated while any mark is still "Not entered".
- Ranks are computed within the learners you are viewing (a class, or all classes). Pick a class for a class position.
- "At or above 50%" is used as the pass line in summaries.
- Teachers see learners, results and insights only for classes they are assigned to.
- Report card remarks are automatic summaries from the mean score; teachers and the principal add their own remarks by hand on the printed card.

## Roadmap

1. Per-learner academic record across all exams (transcript PDF)
2. Component-level marks (papers and CATs with weightings) in the marks screen
3. Subject selection per learner, so electives do not need to be marked Exempt
4. Notifications screen and email/SMS to guardians
5. Optional AI-assisted insights, read-only over authorised data and never changing marks
6. Multi-school onboarding and super admin console
