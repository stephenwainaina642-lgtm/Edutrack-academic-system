export type MarkStatus = "PRESENT" | "ABSENT" | "EXEMPT" | "MISSING";
export type ExamStatus = "DRAFT" | "OPEN" | "MARKING" | "VALIDATED" | "PUBLISHED" | "CLOSED";
export type RankingPolicy = "COMPETITION" | "DENSE" | "NONE";
export type Curriculum = "KCSE_844" | "CBC_CBE";
export type RoundingMode = "HALF_UP" | "HALF_EVEN" | "FLOOR" | "CEIL";

export interface Stream {
  id: string;
  name: string;
  classLevelId: string;
}
export interface ClassLevel {
  id: string;
  name: string;
  order: number;
  streams: Stream[];
}
export interface Subject {
  id: string;
  code: string;
  name: string;
  compulsory: boolean;
  departmentId: string | null;
  department?: { id: string; name: string } | null;
}
export interface Boundary {
  id?: string;
  grade: string;
  minPercent: number;
  points: number | null;
  descriptor: string | null;
}
export interface GradeScale {
  id: string;
  name: string;
  curriculum: Curriculum;
  rounding: RoundingMode;
  decimals: number;
  rankingPolicy: RankingPolicy;
  boundaries: Boundary[];
}
export interface Term {
  id: string;
  name: string;
}
export interface AcademicYear {
  id: string;
  name: string;
  current: boolean;
  terms: Term[];
}
export interface Assignment {
  id: string;
  teacherId: string;
  subjectId: string;
  streamId: string;
  subject: Subject;
  stream: Stream & { classLevel: { id: string; name: string } };
}
export interface Staff {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: string;
  active: boolean;
  assignments: Assignment[];
}
export interface SetupOverview {
  school: { id: string; name: string; curriculum: Curriculum; county: string | null };
  classLevels: ClassLevel[];
  subjects: Subject[];
  departments: { id: string; name: string }[];
  gradeScales: GradeScale[];
  academicYears: AcademicYear[];
  staff: Staff[];
}

export interface ExamSubjectInfo {
  id: string;
  subjectId: string;
  maxMarks: number;
  subject: Subject;
}
export interface Exam {
  id: string;
  name: string;
  status: ExamStatus;
  term: { id: string; name: string; academicYear: { name: string } };
  gradeScale: { id: string; name: string; curriculum: Curriculum; rankingPolicy: RankingPolicy };
  subjects: ExamSubjectInfo[];
}

export interface SubjectCell {
  subject: string;
  code: string;
  status: MarkStatus;
  score: number | null;
  maxMarks: number;
  percent: number | null;
  grade: string | null;
  points: number | null;
  descriptor: string | null;
  rank: number | null;
}
export interface StudentResult {
  studentId: string;
  admissionNumber: string;
  name: string;
  stream: string;
  subjects: SubjectCell[];
  meanPercent: number | null;
  meanGrade: string | null;
  meanDescriptor: string | null;
  totalPoints: number;
  rank: number | null;
}
export interface Summary {
  count: number;
  mean: number | null;
  highest: number | null;
  lowest: number | null;
  passRate: number | null;
}
export interface ResultsResponse {
  exam: {
    id: string;
    name: string;
    status: ExamStatus;
    term: string;
    year: string;
    curriculum: Curriculum;
    rankingPolicy: RankingPolicy;
    scaleName: string;
  };
  subjects: { examSubjectId: string; subject: string; code: string; maxMarks: number }[];
  summary: Summary;
  results: StudentResult[];
}
export interface SubjectAnalysisRow extends Summary {
  subject: string;
  code: string;
  distribution: Record<string, number>;
  absent: number;
  exempt: number;
  missing: number;
}
export interface AnalysisResponse {
  exam: { id: string; name: string };
  gradeOrder: string[];
  subjects: SubjectAnalysisRow[];
}
export interface ReportCardsResponse extends ResultsResponse {
  school: { name: string; county: string | null };
  classMeans: SubjectAnalysisRow[];
}

export interface ComponentDef {
  name: string;
  max: number;
  weight: number;
}
export interface ComponentEntry {
  name: string;
  score: number | null;
  status: MarkStatus;
}
export interface SheetRow {
  studentId: string;
  admissionNumber: string;
  name: string;
  stream: string;
  score: number | null;
  status: MarkStatus;
  components?: ComponentEntry[] | null;
}
export interface SheetResponse {
  examSubject: {
    id: string;
    subject: string;
    maxMarks: number;
    examStatus: ExamStatus;
    elective?: boolean;
    components: ComponentDef[];
  };
  sheet: SheetRow[];
}

export interface StudentListItem {
  id: string;
  admissionNumber: string;
  firstName: string;
  lastName: string;
  gender: string | null;
  guardianPhone: string | null;
  guardianEmail: string | null;
  stream: { id: string; name: string; classLevel: { name: string } };
}

export interface TeacherReport {
  id: string;
  authorId: string;
  title: string;
  body: string;
  recommendations: string | null;
  status: "DRAFT" | "SUBMITTED" | "APPROVED" | "RETURNED";
  reviewNote: string | null;
  updatedAt: string;
  author: { firstName: string; lastName: string };
}

export interface StudentRecord {
  school: { name: string };
  student: { id: string; admissionNumber: string; name: string; gender: string | null; stream: string; streamId: string };
  exams: {
    examId: string;
    name: string;
    term: string;
    year: string;
    curriculum: Curriculum;
    subjects: {
      subject: string;
      code: string;
      status: MarkStatus;
      score: number | null;
      maxMarks: number;
      percent: number | null;
      grade: string | null;
      points: number | null;
      descriptor: string | null;
    }[];
    meanPercent: number | null;
    meanGrade: string | null;
    meanDescriptor: string | null;
    totalPoints: number;
  }[];
}

export interface TermSubjectCell {
  subject: string;
  code: string;
  percent: number | null;
  grade: string | null;
  points: number | null;
  descriptor: string | null;
  rank: number | null;
  byExam: (number | null)[];
}
export interface TermStudentResult {
  studentId: string;
  admissionNumber: string;
  name: string;
  stream: string;
  subjects: TermSubjectCell[];
  examMeans: (number | null)[];
  meanPercent: number | null;
  meanGrade: string | null;
  meanDescriptor: string | null;
  totalPoints: number;
  rank: number | null;
}
export interface TermReportResponse {
  school: { name: string; county: string | null };
  term: { name: string; year: string };
  curriculum: Curriculum;
  rankingPolicy: RankingPolicy;
  scaleName: string;
  exams: { id: string; name: string; weight: number; sharePercent: number }[];
  subjects: { code: string; subject: string }[];
  summary: { count: number; mean: number | null; highest: number | null; lowest: number | null; passRate: number | null };
  results: TermStudentResult[];
}
