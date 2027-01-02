export type MarkStatus = "PRESENT" | "ABSENT" | "EXEMPT" | "MISSING";
export type ExamStatus = "DRAFT" | "OPEN" | "MARKING" | "VALIDATED" | "PUBLISHED" | "CLOSED";
export type RankingPolicy = "COMPETITION" | "DENSE" | "NONE";
export type Curriculum = "KCSE_844" | "CBC_CBE";
export type SchoolType = "PRIMARY" | "JUNIOR" | "BASIC_EDUCATION" | "SECONDARY_844";
export type LevelPhase = "PRE_PRIMARY" | "LOWER_PRIMARY" | "UPPER_PRIMARY" | "JUNIOR_SCHOOL" | "SECONDARY_844";
export type RoundingMode = "HALF_UP" | "HALF_EVEN" | "FLOOR" | "CEIL";

export interface Stream {
  id: string;
  name: string;
  classLevelId: string;
  classTeacherId?: string | null;
}
export interface ClassLevel {
  id: string;
  name: string;
  order: number;
  phase?: LevelPhase;
  streams: Stream[];
  /** Learning areas this class offers. Empty means no restriction. */
  offered?: { subjectId: string }[];
}
export interface Subject {
  id: string;
  code: string;
  name: string;
  compulsory: boolean;
  group?: string;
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
  departmentId?: string | null;
  department?: { id: string; name: string } | null;
  assignments: Assignment[];
}
export interface SetupOverview {
  school: { id: string; name: string; curriculum: Curriculum; schoolType?: SchoolType; county: string | null };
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
  /** Set when the exam was made for one class; null for a school-wide exam. */
  classLevel?: { id: string; name: string } | null;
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
  /** KCSE: true when this subject is one of the best seven that make up the mean grade. */
  counted?: boolean;
}
export interface StudentResult {
  studentId: string;
  admissionNumber: string;
  name: string;
  gender?: string | null;
  stream: string;
  subjects: SubjectCell[];
  meanPercent: number | null;
  meanGrade: string | null;
  meanDescriptor: string | null;
  meanPoints?: number | null;
  totalPoints: number;
  /** KCSE: how many subjects counted, and whether all seven places were filled. */
  bestSeven?: { count: number; complete: boolean } | null;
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
    /** BEST_SEVEN for KCSE: the mean grade comes from the best seven subjects, in points. */
    meanRule?: "BEST_SEVEN" | "ALL";
    /** True when the KCSE rule applies but no subject is in the compulsory group. */
    groupsMissing?: boolean;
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
/** Attendance and remarks saved for a learner this term, printed on report cards. */
export interface CardRecord {
  daysOpen: number | null;
  daysPresent: number | null;
  classTeacherComment: string;
  headTeacherComment: string;
}
export interface ReportCardsResponse extends ResultsResponse {
  school: { name: string; county: string | null };
  classMeans: SubjectAnalysisRow[];
  records?: Record<string, CardRecord>;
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
    /** LEVELS: teachers pick EE/ME/AE/BE instead of typing a mark (early years). */
    entryMode?: "MARKS" | "LEVELS";
    levels?: { grade: string; minPercent: number; descriptor: string | null; representativePercent: number | null }[];
  };
  sheet: SheetRow[];
}

export interface StudentListItem {
  id: string;
  admissionNumber: string;
  firstName: string;
  lastName: string;
  gender: string | null;
  guardianName?: string | null;
  guardianPhone: string | null;
  guardianEmail: string | null;
  upi?: string | null;
  dateOfBirth?: string | null;
  residence?: string | null;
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
      counted?: boolean;
    }[];
    meanPercent: number | null;
    meanGrade: string | null;
    meanDescriptor: string | null;
    meanPoints?: number | null;
    totalPoints: number;
    bestSeven?: { count: number; complete: boolean } | null;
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
  counted?: boolean;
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
  meanPoints?: number | null;
  totalPoints: number;
  bestSeven?: { count: number; complete: boolean } | null;
  rank: number | null;
}
export interface TermReportResponse {
  school: { name: string; county: string | null };
  term: { name: string; year: string };
  curriculum: Curriculum;
  rankingPolicy: RankingPolicy;
  scaleName: string;
  meanRule?: "BEST_SEVEN" | "ALL";
  groupsMissing?: boolean;
  records?: Record<string, CardRecord>;
  exams: { id: string; name: string; weight: number; sharePercent: number }[];
  subjects: { code: string; subject: string }[];
  summary: { count: number; mean: number | null; highest: number | null; lowest: number | null; passRate: number | null };
  results: TermStudentResult[];
}

// ---- Basic education: class analysis, report forms, learner records ------------------------------

export interface Letterhead {
  name: string;
  address: string | null;
  motto: string | null;
  email: string | null;
  phone: string | null;
  principalName: string | null;
  county: string | null;
}

export interface ScaleRow {
  grade: string;
  minPercent: number;
  maxPercent: number;
  points: number | null;
  descriptor: string | null;
}

export interface GroupStat {
  group: string;
  learners: number;
  mean: number | null;
  difference: number | null;
  level: string | null;
}
export interface SubjectRankRow {
  position: number;
  subject: string;
  code: string;
  mean: number | null;
  level: string | null;
  counted: number;
}
export interface SubjectGenderRow {
  subject: string;
  code: string;
  female: number | null;
  male: number | null;
  class: number | null;
  femaleDifference: number | null;
  maleDifference: number | null;
}
export interface DistributionRow {
  group: string;
  counts: Record<string, number>;
  percents: Record<string, number>;
  total: number;
}
export interface ClassAnalysis {
  learners: number;
  classMean: number | null;
  classLevel: string | null;
  subjectRanking: SubjectRankRow[];
  genderOverall: GroupStat[];
  genderBySubject: SubjectGenderRow[];
  levelOrder: string[];
  distribution: DistributionRow[];
  withoutResult: number;
}
export interface ClassAnalysisResponse {
  school: Letterhead;
  exam: ResultsResponse["exam"] & { scale: ScaleRow[] };
  subjects: ResultsResponse["subjects"];
  results: StudentResult[];
  analysis: ClassAnalysis;
}

export interface FormCell {
  percent: number | null;
  level: string | null;
  status: MarkStatus;
}
export interface ReportForm {
  studentId: string;
  name: string;
  admissionNumber: string;
  upi: string | null;
  gender: string | null;
  grade: string;
  stream: string;
  rows: { learningArea: string; code: string; mid: FormCell | null; end: FormCell | null; remark: string }[];
  totals: { total: number; average: number | null; overallLevel: string | null; points: number | null; position: number | null };
  attendance: { daysOpen: number; daysPresent: number | null } | null;
  facilitatorRemark: string;
  remarkIsSuggested: boolean;
  headTeacherRemark: string | null;
}
export interface ReportFormsResponse {
  school: Letterhead;
  term: { name: string; word: string; year: string };
  closing: string;
  opening: string | null;
  scale: ScaleRow[];
  examNames: { mid: string | null; end: string };
  outOf: number;
  forms: ReportForm[];
}

export interface LearnerRecord {
  studentId: string;
  name: string;
  admissionNumber: string;
  daysOpen: number | null;
  daysPresent: number | null;
  classTeacherComment: string;
  headTeacherComment: string;
  cocurricular: string;
}
export interface LearnerRecordsResponse {
  stream: { id: string; name: string };
  canEditHeadRemark: boolean;
  learners: LearnerRecord[];
}

export interface SchoolProfile {
  id: string;
  name: string;
  code: string;
  curriculum: Curriculum;
  schoolType: SchoolType;
  address: string | null;
  motto: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  county: string | null;
  subCounty: string | null;
  category: string | null;
  genderIntake: string | null;
  residence: string | null;
  knecCode: string | null;
  nemisCode: string | null;
  principalName: string | null;
  passMark: number;
  supportThreshold: number;
}

// ---- Timetable ----
export interface TimetablePeriod {
  id: string;
  number: number;
  name: string;
  startTime: string;
  endTime: string;
  isBreak: boolean;
}
export interface TimetableEntry {
  id: string;
  streamId: string;
  periodId: string;
  dayOfWeek: number;
  room: string | null;
  subject: { id: string; name: string; code: string };
  teacher: { id: string; firstName: string; lastName: string };
  stream: { id: string; name: string; classLevel: { name: string } };
}
export interface TimetableOption {
  subjectId: string;
  teacherId: string;
  subject: { id: string; name: string; code: string };
  teacher: { id: string; firstName: string; lastName: string };
}
export interface TimetableGenerateResult {
  applied: boolean;
  placed: number;
  unplaced: { streamId: string; subjectId: string; teacherId: string; missing: number; cls?: string; subject?: string; teacher?: string }[];
}

// ---- Fees ----
export type FeeStatus = "PAID" | "PART" | "UNPAID" | "OVERPAID" | "NO_FEES";
export type FeeApplies = "ALL" | "BOARDERS" | "DAY_SCHOLARS";
export type PayMethod = "CASH" | "MPESA" | "BANK" | "CHEQUE" | "OTHER";
export interface FeeItem {
  id: string;
  termId: string;
  classLevelId: string | null;
  classLevel: { id: string; name: string } | null;
  name: string;
  amount: number;
  appliesTo: FeeApplies;
}
export interface BalanceRow {
  studentId: string;
  admissionNumber: string;
  name: string;
  className: string;
  streamId: string;
  guardianName: string | null;
  guardianPhone: string | null;
  residence: string | null;
  charged: number;
  adjustments: number;
  paid: number;
  termBalance: number;
  balance: number;
  status: FeeStatus;
}
export interface FeeSummary {
  expected: number;
  collected: number;
  outstanding: number;
  collectionRate: number | null;
  learners: number;
  owing: number;
  byClass: { className: string; expected: number; collected: number; outstanding: number; learners: number; owing: number }[];
  byMethod: { method: PayMethod; amount: number; count: number }[];
  recent: { id: string; receiptNo: string; amount: number; method: PayMethod; paidAt: string; learner: string }[];
}
export interface FeeLearner {
  student: { id: string; admissionNumber: string; name: string; className: string; residence: string | null; guardianName: string | null; guardianPhone: string | null };
  statement: { termId: string; term: string; charged: number; adjustments: number; paid: number; balance: number; cumulative: number }[];
  payments: {
    id: string;
    termId: string;
    receiptNo: string;
    amount: number;
    method: PayMethod;
    reference: string | null;
    paidAt: string;
    note: string | null;
    voidedAt: string | null;
    voidReason: string | null;
    recordedBy: string;
  }[];
  adjustments: { id: string; termId: string; amount: number; reason: string; createdAt: string; createdBy: string }[];
}
export interface FeeReceipt {
  receiptNo: string;
  school: string;
  county: string | null;
  learner: string;
  admissionNumber: string;
  className: string;
  guardianName: string | null;
  term: string;
  amount: number;
  method: PayMethod;
  reference: string | null;
  paidAt: string;
  recordedBy: string;
  voided: boolean;
  balanceAfter: number | null;
}

// ---- Boarding ----
export type DormGender = "BOYS" | "GIRLS" | "MIXED";
export type ExeatStatus = "PENDING" | "APPROVED" | "REJECTED" | "OUT" | "RETURNED" | "CANCELLED";
export interface BoardingLearner {
  id: string;
  admissionNumber: string;
  firstName: string;
  lastName: string;
  gender: string | null;
  stream: { name: string; classLevel: { name: string } };
}
export interface Dormitory {
  id: string;
  name: string;
  gender: DormGender;
  capacity: number;
  active: boolean;
  occupied: number;
}
export interface Boarder extends BoardingLearner {
  placement: { id: string; bed: string | null; since: string; dormitory: { id: string; name: string } } | null;
}
export interface Exeat {
  id: string;
  reason: string;
  leaveAt: string;
  returnBy: string;
  returnedAt: string | null;
  status: ExeatStatus;
  overdue: boolean;
  approvedBy: string | null;
  student: BoardingLearner;
}
export interface BoardingSummary {
  boarders: number;
  placed: number;
  unplaced: number;
  beds: number;
  dormitories: { id: string; name: string; gender: DormGender; capacity: number; occupied: number }[];
  pendingExeats: number;
  out: { id: string; returnBy: string; overdue: boolean; student: BoardingLearner }[];
}

// ---- Schemes of work and lesson plans ---------------------------------------------------------------

export interface TeachingOptions {
  subjects: { id: string; name: string; code: string }[];
  classLevels: { id: string; name: string; phase: string }[];
  terms: { id: string; name: string; year: string; current: boolean }[];
  /** A teacher may plan only for these pairs; null means no restriction. */
  pairs: { subjectId: string; classLevelId: string }[] | null;
  readsAll: boolean;
}

export interface SchemeRow {
  week: number;
  lesson: number;
  strand: string;
  subStrand: string;
  outcomes: string;
  inquiry: string;
  experiences: string;
  resources: string;
  assessment: string;
  remarks: string;
}

interface TeachingRefs {
  subject: { id: string; name: string; code: string };
  classLevel: { id: string; name: string };
  term: { id: string; name: string; year: string };
  author: { id: string; firstName: string; lastName: string };
  updatedAt: string;
}

export interface SchemeSummary extends TeachingRefs {
  id: string;
  title: string;
  rowCount: number;
}
export interface Scheme extends SchemeSummary {
  rows: SchemeRow[];
}

export interface LessonContent {
  strand: string;
  subStrand: string;
  outcomes: string;
  inquiry: string;
  competencies: string;
  values: string;
  resources: string;
  introduction: string;
  development: string;
  conclusion: string;
  assessment: string;
  reflection: string;
}

export interface LessonSummary extends TeachingRefs {
  id: string;
  topic: string;
  date: string | null;
  durationMinutes: number;
  status: "DRAFT" | "READY";
  scheme: { id: string; title: string } | null;
}
export interface Lesson extends LessonSummary {
  content: LessonContent;
}
