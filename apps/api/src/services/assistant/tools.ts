import { prisma } from "../../lib/prisma.js";
import { genderGroup } from "../analysis.js";
import { markingProgress, performanceSnapshot, registrySummary } from "../dashboard.js";
import { distribution, rankByMean, rollup } from "../dashboardStats.js";
import { computeExamResults, computeStudentRecord } from "../results.js";
import { clip } from "./toolDefs.js";

/** Tool definitions live in toolDefs.ts so they load without the database. */
export { TOOL_DEFS, clip, type ToolDef } from "./toolDefs.js";

const round1 = (n: number | null | undefined) => (n === null || n === undefined ? null : Math.round(n * 10) / 10);
async function schoolSettings(schoolId: string) {
  return prisma.school.findUnique({
    where: { id: schoolId },
    select: { name: true, curriculum: true, schoolType: true, passMark: true, supportThreshold: true },
  });
}

const examLabel = (e: { name: string; classLevel?: { name: string } | null }) => (e.classLevel ? `${e.name} - ${e.classLevel.name}` : e.name);

export async function runTool(schoolId: string, name: string, input: Record<string, unknown>): Promise<unknown> {
  const school = await schoolSettings(schoolId);
  if (!school) return { error: "School not found" };
  const passMark = school.passMark;

  switch (name) {
    case "school_snapshot": {
      const [registry, marking, performance] = await Promise.all([
        registrySummary(schoolId),
        markingProgress(schoolId),
        performanceSnapshot(schoolId, {}, { passMark, supportThreshold: school.supportThreshold }),
      ]);
      return {
        school: { name: school.name, curriculum: school.curriculum, type: school.schoolType, passMark, supportThreshold: school.supportThreshold },
        learners: { total: registry.total, byClass: registry.byClass, recordsMissing: registry.gaps },
        examsBeingMarked: marking,
        latestPublishedResults: performance ?? "No examination has been published yet.",
      };
    }

    case "list_exams": {
      const exams = await prisma.exam.findMany({
        where: { schoolId },
        orderBy: { createdAt: "desc" },
        take: 40,
        include: { classLevel: true, term: { include: { academicYear: true } } },
      });
      return {
        exams: exams.map((e) => ({ id: e.id, name: examLabel(e), term: `${e.term.name} ${e.term.academicYear.name}`, status: e.status })),
      };
    }

    case "exam_results": {
      const examId = String(input.examId ?? "");
      const top = Math.min(15, Math.max(1, Number(input.top) || 5));
      const r = await computeExamResults(schoolId, examId, {}, passMark);
      if (!r) return { error: "Examination not found. Use list_exams to get a valid id." };
      const scored = r.results.filter((x) => x.meanPercent !== null);
      const bySubject = rankByMean(
        rollup(
          r.results.flatMap((x) => x.subjects.map((c) => ({ key: c.subject, percent: c.percent }))),
          passMark,
        ),
      );
      const byGender = rollup(
        r.results.map((x) => ({ key: genderGroup(x.gender), percent: x.meanPercent })),
        passMark,
      ).filter((g) => g.learners > 0);
      const byClass = rankByMean(rollup(r.results.map((x) => ({ key: x.stream, percent: x.meanPercent })), passMark));
      const sorted = [...scored].sort((a, b) => (b.meanPercent as number) - (a.meanPercent as number));
      const person = (x: (typeof scored)[number]) => ({ name: x.name, class: x.stream, mean: round1(x.meanPercent), grade: x.meanGrade });
      return {
        exam: { name: r.exam.name, status: r.exam.status, scale: r.exam.scaleName, meanRule: r.exam.meanRule },
        learnersWithResults: r.summary.count,
        mean: round1(r.summary.mean),
        passRatePercent: r.summary.passRate === null ? null : round1(r.summary.passRate * 100),
        highest: round1(r.summary.highest),
        lowest: round1(r.summary.lowest),
        bySubject,
        byGender,
        byClass,
        gradeDistribution: distribution(scored.map((x) => x.meanGrade), r.exam.scale.map((s) => s.grade)),
        strongestLearners: sorted.slice(0, top).map(person),
        weakestLearners: sorted.slice(-top).reverse().map(person),
      };
    }

    case "learners_needing_support": {
      const examId = String(input.examId ?? "");
      const threshold = Number(input.threshold) > 0 ? Number(input.threshold) : school.supportThreshold;
      const limit = Math.min(40, Math.max(1, Number(input.limit) || 15));
      const r = await computeExamResults(schoolId, examId, {}, passMark);
      if (!r) return { error: "Examination not found. Use list_exams to get a valid id." };
      const low = r.results
        .filter((x) => x.meanPercent !== null && x.meanPercent < threshold)
        .sort((a, b) => (a.meanPercent as number) - (b.meanPercent as number));
      return {
        thresholdPercent: threshold,
        learnersBelowThreshold: low.length,
        learners: low.slice(0, limit).map((x) => ({
          name: x.name,
          class: x.stream,
          gender: genderGroup(x.gender),
          mean: round1(x.meanPercent),
          weakestSubjects: x.subjects
            .filter((c) => c.percent !== null)
            .sort((a, b) => (a.percent as number) - (b.percent as number))
            .slice(0, 3)
            .map((c) => ({ subject: c.subject, percent: round1(c.percent) })),
        })),
      };
    }

    case "subject_trend": {
      const wanted = String(input.subject ?? "").trim().toLowerCase();
      if (!wanted) return { error: "Say which subject." };
      const exams = await prisma.exam.findMany({
        where: { schoolId, status: { in: ["PUBLISHED", "CLOSED"] } },
        orderBy: [{ term: { startDate: "desc" } }, { createdAt: "desc" }],
        take: 8,
        include: { classLevel: true, term: { include: { academicYear: true } } },
      });
      const out: { exam: string; term: string; learners: number; mean: number | null; passRatePercent: number | null }[] = [];
      for (const e of [...exams].reverse()) {
        const r = await computeExamResults(schoolId, e.id, {}, passMark);
        if (!r) continue;
        const rows = r.results.flatMap((x) =>
          x.subjects.filter((c) => c.subject.toLowerCase().includes(wanted) || c.code.toLowerCase() === wanted).map((c) => ({ key: "s", percent: c.percent })),
        );
        const g = rollup(rows, passMark)[0];
        if (g && g.learners > 0) out.push({ exam: examLabel(e), term: `${e.term.name} ${e.term.academicYear.name}`, learners: g.learners, mean: g.mean, passRatePercent: g.passRate });
      }
      return out.length ? { subject: input.subject, results: out } : { error: "No published results found for that subject." };
    }

    case "learner_record": {
      const q = String(input.query ?? "").trim();
      if (q.length < 2) return { error: "Give an admission number or at least two letters of the name." };
      const matches = await prisma.student.findMany({
        where: {
          schoolId,
          active: true,
          OR: [
            { admissionNumber: { equals: q, mode: "insensitive" } },
            { firstName: { contains: q, mode: "insensitive" } },
            { lastName: { contains: q, mode: "insensitive" } },
          ],
        },
        take: 6,
        include: { stream: { include: { classLevel: true } } },
      });
      if (matches.length === 0) return { matches: [], note: "No learner matches." };
      if (matches.length > 1) {
        return {
          matches: matches.map((m) => ({ name: `${m.firstName} ${m.lastName}`, admissionNumber: m.admissionNumber, class: `${m.stream.classLevel.name} ${m.stream.name}` })),
          note: "Several learners match. Ask which one.",
        };
      }
      const record = await computeStudentRecord(schoolId, matches[0].id);
      if (!record) return { error: "Learner not found." };
      return { ...record, exams: record.exams.slice(-8) };
    }

    default:
      return { error: `Unknown tool: ${name}` };
  }
}
