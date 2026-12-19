import { randomInt } from "node:crypto";
import {
  CBE_8_LEVEL_BOUNDARIES,
  CBE_DEFAULT_BOUNDARIES,
  KCSE_DEFAULT_BOUNDARIES,
  type Boundary,
} from "./grading.js";

export type Curriculum = "KCSE_844" | "CBC_CBE";
export type SchoolType = "PRIMARY" | "JUNIOR" | "BASIC_EDUCATION" | "SECONDARY_844";
export type LevelPhase = "PRE_PRIMARY" | "LOWER_PRIMARY" | "UPPER_PRIMARY" | "JUNIOR_SCHOOL" | "SECONDARY_844";
export type SubjectGroup = "COMPULSORY" | "SCIENCE" | "HUMANITY" | "APPLIED" | "OTHER";

export const SCHOOL_TYPES: SchoolType[] = ["PRIMARY", "JUNIOR", "BASIC_EDUCATION", "SECONDARY_844"];

export const SCHOOL_TYPE_LABEL: Record<SchoolType, string> = {
  PRIMARY: "Primary school (PP1 to Grade 6)",
  JUNIOR: "Junior school (Grade 7 to 9)",
  BASIC_EDUCATION: "Basic education (PP1 to Grade 9)",
  SECONDARY_844: "Secondary school, 8-4-4 (Form 1 to 4)",
};

export const PHASE_LABEL: Record<LevelPhase, string> = {
  PRE_PRIMARY: "Pre-primary",
  LOWER_PRIMARY: "Lower primary",
  UPPER_PRIMARY: "Upper primary",
  JUNIOR_SCHOOL: "Junior school",
  SECONDARY_844: "Secondary (8-4-4)",
};

export function curriculumOf(type: SchoolType): Curriculum {
  return type === "SECONDARY_844" ? "KCSE_844" : "CBC_CBE";
}

export interface DefaultSubject {
  code: string;
  name: string;
  department: string;
  /** Compulsory subjects apply to every learner. Electives need learners enrolled in Setup. */
  compulsory: boolean;
  group: SubjectGroup;
  /** Stages that offer this subject. Decides which class levels get it. */
  phases: LevelPhase[];
}

export interface DefaultClassLevel {
  name: string;
  order: number;
  phase: LevelPhase;
}

export interface DefaultScale {
  name: string;
  entryMode: "MARKS" | "LEVELS";
  rankingPolicy: "COMPETITION" | "NONE";
  meanMethod: "PERCENT" | "POINTS";
  subjectRule: "ALL" | "BEST_SEVEN";
  isDefault: boolean;
  boundaries: Boundary[];
}

export interface SchoolDefaults {
  schoolType: SchoolType;
  curriculum: Curriculum;
  classLevels: DefaultClassLevel[];
  departments: string[];
  subjects: DefaultSubject[];
  gradeScales: DefaultScale[];
}

const SEC: LevelPhase[] = ["SECONDARY_844"];

const KCSE_SUBJECTS: DefaultSubject[] = [
  { code: "101", name: "English", department: "Languages", compulsory: true, group: "COMPULSORY", phases: SEC },
  { code: "102", name: "Kiswahili", department: "Languages", compulsory: true, group: "COMPULSORY", phases: SEC },
  { code: "121", name: "Mathematics", department: "Mathematics", compulsory: true, group: "COMPULSORY", phases: SEC },
  { code: "231", name: "Biology", department: "Sciences", compulsory: true, group: "SCIENCE", phases: SEC },
  { code: "232", name: "Physics", department: "Sciences", compulsory: true, group: "SCIENCE", phases: SEC },
  { code: "233", name: "Chemistry", department: "Sciences", compulsory: true, group: "SCIENCE", phases: SEC },
  { code: "311", name: "History and Government", department: "Humanities", compulsory: true, group: "HUMANITY", phases: SEC },
  { code: "312", name: "Geography", department: "Humanities", compulsory: true, group: "HUMANITY", phases: SEC },
  { code: "313", name: "Christian Religious Education", department: "Humanities", compulsory: false, group: "HUMANITY", phases: SEC },
  { code: "314", name: "Islamic Religious Education", department: "Humanities", compulsory: false, group: "HUMANITY", phases: SEC },
  { code: "441", name: "Home Science", department: "Technical and Applied", compulsory: false, group: "APPLIED", phases: SEC },
  { code: "442", name: "Art and Design", department: "Technical and Applied", compulsory: false, group: "APPLIED", phases: SEC },
  { code: "443", name: "Agriculture", department: "Technical and Applied", compulsory: false, group: "APPLIED", phases: SEC },
  { code: "451", name: "Computer Studies", department: "Technical and Applied", compulsory: false, group: "APPLIED", phases: SEC },
  { code: "501", name: "French", department: "Languages", compulsory: false, group: "OTHER", phases: SEC },
  { code: "565", name: "Business Studies", department: "Technical and Applied", compulsory: false, group: "APPLIED", phases: SEC },
];

const PP: LevelPhase = "PRE_PRIMARY";
const LP: LevelPhase = "LOWER_PRIMARY";
const UP: LevelPhase = "UPPER_PRIMARY";
const JS: LevelPhase = "JUNIOR_SCHOOL";

const sub = (code: string, name: string, department: string, phases: LevelPhase[]): DefaultSubject => ({
  code,
  name,
  department,
  compulsory: true,
  group: "OTHER",
  phases,
});

/** CBC learning areas by stage, following the KICD curriculum designs. Schools can edit them in Setup. */
const CBC_SUBJECTS: DefaultSubject[] = [
  // Pre-primary
  sub("LAN", "Language Activities", "Languages", [PP]),
  sub("PCA", "Psychomotor and Creative Activities", "Creative Arts and Sports", [PP]),
  // Pre-primary and lower primary
  sub("MAA", "Mathematical Activities", "Mathematics", [PP, LP]),
  sub("ENV", "Environmental Activities", "Sciences", [PP, LP]),
  sub("RLA", "Religious Education Activities", "Humanities", [PP, LP]),
  // Lower primary
  sub("ELA", "English Language Activities", "Languages", [LP]),
  sub("KLA", "Kiswahili Language Activities", "Languages", [LP]),
  sub("ILA", "Indigenous Language Activities", "Languages", [LP]),
  sub("CRA", "Creative Activities", "Creative Arts and Sports", [LP]),
  // Upper primary and junior school
  sub("ENG", "English", "Languages", [UP, JS]),
  sub("KIS", "Kiswahili", "Languages", [UP, JS]),
  sub("MAT", "Mathematics", "Mathematics", [UP, JS]),
  sub("REL", "Religious Education", "Humanities", [UP, JS]),
  sub("SST", "Social Studies", "Humanities", [UP, JS]),
  sub("AGN", "Agriculture and Nutrition", "Technical and Applied", [UP, JS]),
  // Upper primary only
  sub("SAT", "Science and Technology", "Sciences", [UP]),
  sub("CRT", "Creative Arts", "Creative Arts and Sports", [UP]),
  sub("PHE", "Physical and Health Education", "Creative Arts and Sports", [UP]),
  // Junior school only
  sub("INS", "Integrated Science", "Sciences", [JS]),
  sub("HLE", "Health Education", "Sciences", [JS]),
  sub("PTS", "Pre-Technical Studies", "Technical and Applied", [JS]),
  sub("BUS", "Business Studies", "Technical and Applied", [JS]),
  sub("LSK", "Life Skills Education", "Humanities", [JS]),
  sub("CAS", "Creative Arts and Sports", "Creative Arts and Sports", [JS]),
];

function levels(names: string[], phaseOf: (name: string) => LevelPhase): DefaultClassLevel[] {
  return names.map((name, i) => ({ name, order: i + 1, phase: phaseOf(name) }));
}

const grade = (n: number) => `Grade ${n}`;

function cbcPhase(name: string): LevelPhase {
  if (name.startsWith("PP")) return PP;
  const n = Number(name.replace("Grade ", ""));
  if (n <= 3) return LP;
  if (n <= 6) return UP;
  return JS;
}

function classLevelsFor(type: SchoolType): DefaultClassLevel[] {
  switch (type) {
    case "PRIMARY":
      return levels(["PP1", "PP2", ...[1, 2, 3, 4, 5, 6].map(grade)], cbcPhase);
    case "JUNIOR":
      return levels([7, 8, 9].map(grade), cbcPhase);
    case "BASIC_EDUCATION":
      return levels(["PP1", "PP2", ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map(grade)], cbcPhase);
    case "SECONDARY_844":
      return levels([1, 2, 3, 4].map((f) => `Form ${f}`), () => "SECONDARY_844");
  }
}

const CBE_4: DefaultScale = {
  name: "CBE 4-level",
  entryMode: "MARKS",
  rankingPolicy: "NONE",
  meanMethod: "PERCENT",
  subjectRule: "ALL",
  isDefault: false,
  boundaries: CBE_DEFAULT_BOUNDARIES,
};
const CBE_8: DefaultScale = { ...CBE_4, name: "CBE 8-level", boundaries: CBE_8_LEVEL_BOUNDARIES };
const EARLY_YEARS: DefaultScale = {
  ...CBE_4,
  name: "Early years levels (EE, ME, AE, BE)",
  entryMode: "LEVELS",
};
const KCSE_SCALE: DefaultScale = {
  name: "KCSE 12-point",
  entryMode: "MARKS",
  rankingPolicy: "COMPETITION",
  meanMethod: "POINTS",
  subjectRule: "BEST_SEVEN",
  isDefault: true,
  boundaries: KCSE_DEFAULT_BOUNDARIES,
};

function scalesFor(type: SchoolType, hasEarlyYears: boolean): DefaultScale[] {
  if (type === "SECONDARY_844") return [KCSE_SCALE];
  if (type === "JUNIOR") return [{ ...CBE_8, isDefault: true }, CBE_4];
  const scales: DefaultScale[] = [{ ...CBE_4, isDefault: true }, CBE_8];
  if (hasEarlyYears) scales.push(EARLY_YEARS);
  return scales;
}

/** Everything a new school of this type starts with, so its admin can add streams and learners at once. */
export function defaultsForType(type: SchoolType): SchoolDefaults {
  const classLevels = classLevelsFor(type);
  const phases = new Set(classLevels.map((c) => c.phase));
  const pool = type === "SECONDARY_844" ? KCSE_SUBJECTS : CBC_SUBJECTS;
  const subjects = pool.filter((s) => s.phases.some((p) => phases.has(p)));
  const hasEarlyYears = phases.has(PP) || phases.has(LP);
  return {
    schoolType: type,
    curriculum: curriculumOf(type),
    classLevels,
    departments: unique(subjects.map((s) => s.department)),
    subjects,
    gradeScales: scalesFor(type, hasEarlyYears),
  };
}

/** Older callers only know the curriculum: 8-4-4 means secondary, CBC means junior school. */
export function defaultsFor(curriculum: Curriculum): SchoolDefaults {
  return defaultsForType(curriculum === "KCSE_844" ? "SECONDARY_844" : "JUNIOR");
}

/** Which (class level, subject code) pairs a school of this type offers. */
export function subjectMatrix(defaults: SchoolDefaults): { levelName: string; subjectCode: string }[] {
  const out: { levelName: string; subjectCode: string }[] = [];
  for (const level of defaults.classLevels) {
    for (const s of defaults.subjects) {
      if (s.phases.includes(level.phase)) out.push({ levelName: level.name, subjectCode: s.code });
    }
  }
  return out;
}

/** The class level that follows this one in the same school, or null at the end of the school. */
export function nextLevel<T extends { order: number }>(current: T, all: T[]): T | null {
  const later = all.filter((l) => l.order > current.order).sort((a, b) => a.order - b.order);
  return later[0] ?? null;
}

function unique<T>(xs: T[]): T[] {
  return [...new Set(xs)];
}

export interface CalendarDefaults {
  year: { name: string; startDate: Date; endDate: Date };
  terms: { name: string; startDate: Date; endDate: Date }[];
}

const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));

/** Typical Kenyan school calendar. Exact dates change each year, so the admin adjusts them in Setup. */
export function defaultCalendar(year: number): CalendarDefaults {
  return {
    year: { name: String(year), startDate: utc(year, 1, 5), endDate: utc(year, 11, 27) },
    terms: [
      { name: "Term 1", startDate: utc(year, 1, 5), endDate: utc(year, 4, 3) },
      { name: "Term 2", startDate: utc(year, 4, 27), endDate: utc(year, 7, 31) },
      { name: "Term 3", startDate: utc(year, 8, 24), endDate: utc(year, 11, 27) },
    ],
  };
}

const UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const LOWER = "abcdefghijkmnpqrstuvwxyz";
const DIGITS = "23456789";

/** 12 characters with upper, lower and digits, leaving out look-alikes (O/0, l/1/I). */
export function generateTempPassword(length = 12, pick: (max: number) => number = (n) => randomInt(n)): string {
  const all = UPPER + LOWER + DIGITS;
  const chars = [UPPER[pick(UPPER.length)], LOWER[pick(LOWER.length)], DIGITS[pick(DIGITS.length)]];
  while (chars.length < length) chars.push(all[pick(all.length)]);
  // Fisher-Yates shuffle so the guaranteed characters are not always first.
  for (let i = chars.length - 1; i > 0; i--) {
    const j = pick(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

const STOP_WORDS = new Set(["THE", "OF", "AND", "SCHOOL"]);

/** "Moi Girls High School" -> "MGH". Single words use their first letters. Letters only. */
export function schoolCodePrefix(name: string): string {
  const words = name
    .toUpperCase()
    .replace(/[^A-Z\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  const significant = words.filter((w) => !STOP_WORDS.has(w));
  const use = significant.length > 0 ? significant : words;
  if (use.length === 0) return "SCH";
  if (use.length === 1) return use[0].slice(0, 4);
  return use.slice(0, 5).map((w) => w[0]).join("");
}

/** Prefix plus a 3-digit number, e.g. "MGH417". Callers retry on the rare clash. */
export function makeSchoolCode(name: string, pick: (max: number) => number = (n) => randomInt(n)): string {
  return `${schoolCodePrefix(name)}${String(100 + pick(900))}`;
}

export const SCHOOL_CODE_PATTERN = /^[A-Z0-9-]{3,12}$/;
