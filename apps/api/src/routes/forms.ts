import { Router, type Request } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { audit } from "../lib/audit.js";
import { asyncHandler } from "../middleware/error.js";
import { requireRole, schoolOf } from "../middleware/auth.js";
import { analyseClass } from "../services/analysis.js";
import { subjectRemark, suggestFacilitatorRemark, termWord, titleCase } from "../services/remarks.js";
import { computeExamResults, teacherStreamIds, type ResultScope } from "../services/results.js";
import { LEADERSHIP, RESULT_VIEWERS } from "../services/permissions.js";

/** Class analysis, learner report forms and the term records that feed them. */
export const formsRouter = Router();

const RECORD_EDITORS: string[] = [...LEADERSHIP, "DIRECTOR_OF_STUDIES"];

function str(v: unknown): string | undefined {
  return typeof v === "string" && v ? v : undefined;
}

async function scopeFor(req: Request): Promise<ResultScope> {
  const allowedStreamIds = req.user!.role === "TEACHER" ? await teacherStreamIds(req.user!.id) : null;
  return { streamId: str(req.query.streamId), classLevelId: str(req.query.classLevelId), allowedStreamIds };
}

async function letterhead(schoolId: string) {
  const s = await prisma.school.findUnique({ where: { id: schoolId } });
  if (!s) return null;
  return {
    name: s.name,
    address: s.address,
    motto: s.motto,
    email: s.contactEmail,
    phone: s.contactPhone,
    principalName: s.principalName,
    county: s.county,
  };
}

/**
 * Everything the class analysis report shows for one exam: the results table, subjects ranked by
 * class mean, gender analysis, and how many learners sit at each performance level. Scope it to
 * a stream or to a whole class level (all streams of Grade 7, say).
 */
formsRouter.get(
  "/class-analysis",
  requireRole(...RESULT_VIEWERS),
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const examId = str(req.query.examId);
    if (!examId) return res.status(400).json({ error: "Choose an exam" });
    const [school, data] = await Promise.all([
      letterhead(schoolId),
      computeExamResults(schoolId, examId, await scopeFor(req)),
    ]);
    if (!school || !data) return res.status(404).json({ error: "Exam not found" });

    const analysis = analyseClass(
      data.results.map((r) => ({
        studentId: r.studentId,
        gender: r.gender,
        meanPercent: r.meanPercent,
        meanGrade: r.meanGrade,
        subjects: r.subjects.map((s) => ({ subject: s.subject, code: s.code, percent: s.percent })),
      })),
      data.exam.scale.map((b) => ({ grade: b.grade, minPercent: b.minPercent, points: b.points, descriptor: b.descriptor })),
      data.exam.rankingPolicy,
    );
    res.json({ school, exam: data.exam, subjects: data.subjects, results: data.results, analysis });
  }),
);

const REPORTABLE = ["PUBLISHED", "CLOSED"];

/**
 * Data for printed learner report forms: mid-term and end-term side by side, a remark for each
 * learning area, overall totals, and the facilitator's remark. Only published exams can be
 * printed, because forms go to guardians.
 */
formsRouter.get(
  "/report-forms",
  requireRole(...RESULT_VIEWERS),
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const endExamId = str(req.query.endExamId);
    const midExamId = str(req.query.midExamId);
    if (!endExamId) return res.status(400).json({ error: "Choose the end-term exam" });
    if (midExamId === endExamId) return res.status(400).json({ error: "The mid-term and end-term exams must be different" });
    const scope = await scopeFor(req);

    const [school, end, mid] = await Promise.all([
      letterhead(schoolId),
      computeExamResults(schoolId, endExamId, scope),
      midExamId ? computeExamResults(schoolId, midExamId, scope) : Promise.resolve(null),
    ]);
    if (!school || !end) return res.status(404).json({ error: "Exam not found" });
    if (midExamId && !mid) return res.status(404).json({ error: "Mid-term exam not found" });
    for (const e of [end, mid]) {
      if (e && !REPORTABLE.includes(e.exam.status)) {
        return res.status(409).json({ error: `Publish "${e.exam.name}" before printing report forms` });
      }
    }
    if (mid && (mid.exam.term !== end.exam.term || mid.exam.year !== end.exam.year)) {
      return res.status(400).json({ error: "The mid-term and end-term exams must be in the same term" });
    }

    const endExam = await prisma.exam.findFirst({
      where: { id: endExamId, schoolId },
      include: { term: { include: { academicYear: true } } },
    });
    if (!endExam) return res.status(404).json({ error: "Exam not found" });
    const upcoming = await prisma.term.findFirst({
      where: { academicYear: { schoolId }, startDate: { gt: endExam.term.endDate } },
      orderBy: { startDate: "asc" },
    });

    const studentIds = end.results.map((r) => r.studentId);
    const [records, people] = await Promise.all([
      prisma.learnerTermRecord.findMany({ where: { termId: endExam.termId, studentId: { in: studentIds } } }),
      prisma.student.findMany({
        where: { id: { in: studentIds } },
        select: { id: true, firstName: true, upi: true, stream: { select: { name: true, classLevel: { select: { name: true } } } } },
      }),
    ]);
    const recordOf = new Map(records.map((r) => [r.studentId, r]));
    const personOf = new Map(people.map((p) => [p.id, p]));
    const midOf = new Map((mid?.results ?? []).map((r) => [r.studentId, r]));
    const showPosition = end.exam.rankingPolicy !== "NONE";

    const forms = end.results.map((r) => {
      const midRow = midOf.get(r.studentId);
      const person = personOf.get(r.studentId);
      const rec = recordOf.get(r.studentId);

      const cellOf = (row: typeof r | undefined, code: string) => row?.subjects.find((s) => s.code === code);
      const shown = (c: ReturnType<typeof cellOf>) =>
        c ? { percent: c.percent, level: c.grade, status: c.status } : null;

      const areaCodes = end.subjects.map((s) => s.code);
      for (const s of mid?.subjects ?? []) if (!areaCodes.includes(s.code)) areaCodes.push(s.code);
      const rows = areaCodes.map((code) => {
        const e = cellOf(r, code);
        const m = cellOf(midRow, code);
        const name = end.subjects.find((s) => s.code === code)?.subject ?? mid!.subjects.find((s) => s.code === code)!.subject;
        return {
          learningArea: name,
          code,
          mid: shown(m),
          end: shown(e),
          remark: e && e.percent !== null ? subjectRemark(e.grade, `${r.studentId}|${code}`) : "",
        };
      });

      const counted = r.subjects.filter((s) => s.percent !== null);
      const total = counted.reduce((a, s) => a + (s.percent as number), 0);
      const suggested = suggestFacilitatorRemark(
        person?.firstName ?? r.name.split(" ")[0],
        r.meanGrade,
        r.subjects.map((s) => ({ name: s.subject, level: s.grade, percent: s.percent })),
      );
      return {
        studentId: r.studentId,
        name: titleCase(r.name),
        admissionNumber: r.admissionNumber,
        upi: person?.upi ?? null,
        gender: r.gender,
        grade: person?.stream.classLevel.name ?? "",
        stream: person?.stream.name ?? "",
        rows,
        totals: {
          total: Math.round(total * 10) / 10,
          average: r.meanPercent,
          overallLevel: r.meanGrade,
          points: r.meanPoints,
          position: showPosition ? r.rank : null,
        },
        attendance: rec && rec.daysOpen !== null ? { daysOpen: rec.daysOpen, daysPresent: rec.daysPresent } : null,
        facilitatorRemark: rec?.classTeacherComment?.trim() || suggested,
        remarkIsSuggested: !rec?.classTeacherComment?.trim(),
        headTeacherRemark: rec?.headTeacherComment?.trim() || null,
      };
    });

    res.json({
      school,
      term: { name: endExam.term.name, word: termWord(endExam.term.name), year: endExam.term.academicYear.name },
      closing: endExam.term.endDate,
      opening: upcoming?.startDate ?? null,
      scale: end.exam.scale,
      examNames: { mid: mid?.exam.name ?? null, end: end.exam.name },
      outOf: forms.length,
      forms,
    });
  }),
);

// ---- Learner term records: attendance and comments -------------------------------------------------

/** Who may write a learner's record: leadership for anyone, a teacher only for the class they run. */
async function recordAccess(req: Request, streamId: string): Promise<"leadership" | "class-teacher" | null> {
  const role = req.user!.role;
  if (role === "SUPER_ADMIN" || RECORD_EDITORS.includes(role)) return "leadership";
  if (role === "TEACHER" || role === "HOD") {
    const stream = await prisma.stream.findFirst({ where: { id: streamId, classTeacherId: req.user!.id }, select: { id: true } });
    return stream ? "class-teacher" : null;
  }
  return null;
}

formsRouter.get(
  "/records",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const termId = str(req.query.termId);
    const streamId = str(req.query.streamId);
    if (!termId || !streamId) return res.status(400).json({ error: "Choose a term and a class" });
    const stream = await prisma.stream.findFirst({ where: { id: streamId, classLevel: { schoolId } }, include: { classLevel: true } });
    if (!stream) return res.status(404).json({ error: "Class not found" });
    const access = await recordAccess(req, stream.id);
    if (!access) return res.status(403).json({ error: "Only the class teacher or school leadership can see these records" });
    const term = await prisma.term.findFirst({ where: { id: termId, academicYear: { schoolId } } });
    if (!term) return res.status(404).json({ error: "Term not found" });

    const students = await prisma.student.findMany({
      where: { schoolId, streamId: stream.id, active: true },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
      include: { termRecords: { where: { termId } } },
    });
    res.json({
      stream: { id: stream.id, name: `${stream.classLevel.name} ${stream.name}` },
      canEditHeadRemark: access === "leadership",
      learners: students.map((s) => {
        const r = s.termRecords[0];
        return {
          studentId: s.id,
          name: `${s.firstName} ${s.lastName}`,
          admissionNumber: s.admissionNumber,
          daysOpen: r?.daysOpen ?? null,
          daysPresent: r?.daysPresent ?? null,
          classTeacherComment: r?.classTeacherComment ?? "",
          headTeacherComment: r?.headTeacherComment ?? "",
          cocurricular: r?.cocurricular ?? "",
        };
      }),
    });
  }),
);

const recordSchema = z
  .object({
    daysOpen: z.number().int().min(0).max(366).nullable().optional(),
    daysPresent: z.number().int().min(0).max(366).nullable().optional(),
    classTeacherComment: z.string().trim().max(600).optional(),
    headTeacherComment: z.string().trim().max(600).optional(),
    cocurricular: z.string().trim().max(300).optional(),
  })
  .refine((d) => d.daysOpen == null || d.daysPresent == null || d.daysPresent <= d.daysOpen, {
    message: "Days present cannot be more than days the school was open",
  });

formsRouter.put(
  "/records/:studentId/:termId",
  asyncHandler(async (req, res) => {
    const schoolId = schoolOf(req, res);
    if (!schoolId) return;
    const data = recordSchema.parse(req.body);
    const student = await prisma.student.findFirst({ where: { id: req.params.studentId, schoolId } });
    if (!student) return res.status(404).json({ error: "Learner not found" });
    const term = await prisma.term.findFirst({ where: { id: req.params.termId, academicYear: { schoolId } } });
    if (!term) return res.status(404).json({ error: "Term not found" });
    const access = await recordAccess(req, student.streamId);
    if (!access) return res.status(403).json({ error: "Only the class teacher or school leadership can change these records" });
    if (data.headTeacherComment !== undefined && access !== "leadership") {
      return res.status(403).json({ error: "Only school leadership can write the headteacher's remark" });
    }

    const record = await prisma.learnerTermRecord.upsert({
      where: { studentId_termId: { studentId: student.id, termId: term.id } },
      create: { schoolId, studentId: student.id, termId: term.id, ...data, updatedById: req.user!.id },
      update: { ...data, updatedById: req.user!.id },
    });
    await audit({ schoolId, userId: req.user!.id, action: "learnerRecord.update", entity: "Student", entityId: student.id });
    res.json({ record });
  }),
);
