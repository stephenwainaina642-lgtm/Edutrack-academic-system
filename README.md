# EduTrack

Secondary School Examination Analysis and Academic Management System supporting Kenya's 8-4-4/KCSE and CBC/CBE curricula.

## Stack

- **Web:** React, TypeScript, Vite (`apps/web`)
- **API:** Node.js, Express, TypeScript, Zod (`apps/api`)
- **Data:** PostgreSQL via Prisma (`apps/api/prisma/schema.prisma`)

## What is in this first commit

- Multi-school-ready data model: schools, users and roles, departments, academic years and terms, class levels and streams, subjects, students, teacher assignments, grade scales, exams, marks, teacher reports, notifications and audit logs.
- Grading engine (`apps/api/src/services/grading.ts`) with school-defined boundaries, rounding modes, weighted means, ranking policies (competition, dense, none for CBC) and unit tests. Absent, exempt and missing marks are never treated as zero.
- REST API with JWT auth and role-based access: login, students, exams (create, status workflow, progress, results, subject analysis), bulk marks entry with per-row validation, teacher-to-principal report workflow, dashboard counts.
- Web shell with login and a principal/teacher overview dashboard.
- Seed data: demo school, KCSE 12-point and CBE 4-level grade scales, a Form 1 stream, subjects, students and an exam in marking.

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

## Roadmap

1. Excel/CSV mark import (client-side parsing feeding the existing bulk endpoint)
2. Admin screens: students, classes and streams, subjects, teacher assignments, grade scale editor
3. Mark entry and results screens in the web app
4. PDF report cards and bulk class reports
5. Trends across exams, learners needing support, CBC competency reporting
6. Optional AI-assisted insights, read-only over authorised data
7. Multi-school onboarding and super admin console
