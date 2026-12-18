import { randomInt } from "node:crypto";
import { CBE_DEFAULT_BOUNDARIES, KCSE_DEFAULT_BOUNDARIES, type Boundary } from "./grading.js";

export type Curriculum = "KCSE_844" | "CBC_CBE";

export interface DefaultSubject {
  code: string;
  name: string;
  department: string;
  /** Compulsory subjects apply to every learner. Electives need learners enrolled in Setup. */
  compulsory: boolean;
}

export interface SchoolDefaults {
  classLevels: { name: string; order: number }[];
  departments: string[];
  subjects: DefaultSubject[];
  gradeScale: {
    name: string;
    rankingPolicy: "COMPETITION" | "NONE";
    boundaries: Boundary[];
  };
}

const KCSE_SUBJECTS: DefaultSubject[] = [
  { code: "101", name: "English", department: "Languages", compulsory: true },
  { code: "102", name: "Kiswahili", department: "Languages", compulsory: true },
  { code: "121", name: "Mathematics", department: "Mathematics", compulsory: true },
  { code: "231", name: "Biology", department: "Sciences", compulsory: true },
  { code: "232", name: "Physics", department: "Sciences", compulsory: true },
  { code: "233", name: "Chemistry", department: "Sciences", compulsory: true },
  { code: "311", name: "History and Government", department: "Humanities", compulsory: true },
  { code: "312", name: "Geography", department: "Humanities", compulsory: true },
  { code: "313", name: "Christian Religious Education", department: "Humanities", compulsory: false },
  { code: "314", name: "Islamic Religious Education", department: "Humanities", compulsory: false },
  { code: "441", name: "Home Science", department: "Technical and Applied", compulsory: false },
  { code: "443", name: "Agriculture", department: "Technical and Applied", compulsory: false },
  { code: "451", name: "Computer Studies", department: "Technical and Applied", compulsory: false },
  { code: "565", name: "Business Studies", department: "Technical and Applied", compulsory: false },
];

const CBC_SUBJECTS: DefaultSubject[] = [
  { code: "ENG", name: "English", department: "Languages", compulsory: true },
  { code: "KIS", name: "Kiswahili", department: "Languages", compulsory: true },
  { code: "MAT", name: "Mathematics", department: "Mathematics", compulsory: true },
  { code: "INS", name: "Integrated Science", department: "Sciences", compulsory: true },
  { code: "SST", name: "Social Studies", department: "Humanities", compulsory: true },
  { code: "REL", name: "Religious Education", department: "Humanities", compulsory: true },
  { code: "PTS", name: "Pre-Technical Studies", department: "Technical and Applied", compulsory: true },
  { code: "AGN", name: "Agriculture and Nutrition", department: "Technical and Applied", compulsory: true },
  { code: "CAS", name: "Creative Arts and Sports", department: "Technical and Applied", compulsory: true },
];

/** What a new school starts with, so its admin can add streams and learners straight away. */
export function defaultsFor(curriculum: Curriculum): SchoolDefaults {
  if (curriculum === "CBC_CBE") {
    return {
      classLevels: [7, 8, 9].map((g, i) => ({ name: `Grade ${g}`, order: i + 1 })),
      departments: unique(CBC_SUBJECTS.map((s) => s.department)),
      subjects: CBC_SUBJECTS,
      gradeScale: { name: "CBE 4-level", rankingPolicy: "NONE", boundaries: CBE_DEFAULT_BOUNDARIES },
    };
  }
  return {
    classLevels: [1, 2, 3, 4].map((f) => ({ name: `Form ${f}`, order: f })),
    departments: unique(KCSE_SUBJECTS.map((s) => s.department)),
    subjects: KCSE_SUBJECTS,
    gradeScale: { name: "KCSE 12-point", rankingPolicy: "COMPETITION", boundaries: KCSE_DEFAULT_BOUNDARIES },
  };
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
