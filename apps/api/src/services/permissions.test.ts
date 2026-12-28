import { describe, expect, it } from "vitest";
import { ACADEMIC_OFFICE, LEADERSHIP, LEARNER_ADMIN, MARK_ENTRY, REPORT_REVIEWERS, RESULT_VIEWERS, canCreateRole, canManageAccount, isAssignmentScoped } from "./permissions.js";

describe("role groups", () => {
  it("lets a registrar admit learners but not enter marks, see results or run exams", () => {
    expect(LEARNER_ADMIN).toContain("REGISTRAR");
    expect(MARK_ENTRY).not.toContain("REGISTRAR");
    expect(RESULT_VIEWERS).not.toContain("REGISTRAR");
    expect(ACADEMIC_OFFICE).not.toContain("REGISTRAR");
  });
  it("lets the director of studies run exams and review reports without being school leadership", () => {
    expect(ACADEMIC_OFFICE).toContain("DIRECTOR_OF_STUDIES");
    expect(REPORT_REVIEWERS).toContain("DIRECTOR_OF_STUDIES");
    expect(LEADERSHIP).not.toContain("DIRECTOR_OF_STUDIES");
  });
  it("gives a deputy principal the same reach as leadership", () => {
    expect(LEADERSHIP).toContain("DEPUTY_PRINCIPAL");
    expect(REPORT_REVIEWERS).toContain("DEPUTY_PRINCIPAL");
  });
  it("lets teachers enter marks and see results but not run exams", () => {
    expect(MARK_ENTRY).toContain("TEACHER");
    expect(RESULT_VIEWERS).toContain("TEACHER");
    expect(ACADEMIC_OFFICE).not.toContain("TEACHER");
    expect(ACADEMIC_OFFICE).not.toContain("HOD");
  });
  it("limits only teachers to their assigned classes", () => {
    expect(isAssignmentScoped("TEACHER")).toBe(true);
    for (const r of ["HOD", "PRINCIPAL", "DIRECTOR_OF_STUDIES", "SCHOOL_ADMIN"] as const) expect(isAssignmentScoped(r)).toBe(false);
  });
});

describe("canCreateRole", () => {
  it("stops a deputy from creating a principal or administrator", () => {
    expect(canCreateRole("DEPUTY_PRINCIPAL", "PRINCIPAL")).toBe(false);
    expect(canCreateRole("DEPUTY_PRINCIPAL", "SCHOOL_ADMIN")).toBe(false);
    expect(canCreateRole("DEPUTY_PRINCIPAL", "TEACHER")).toBe(true);
  });
  it("lets the principal and school admin create any school role, and the platform admin too", () => {
    expect(canCreateRole("PRINCIPAL", "SCHOOL_ADMIN")).toBe(true);
    expect(canCreateRole("SCHOOL_ADMIN", "PRINCIPAL")).toBe(true);
    expect(canCreateRole("SUPER_ADMIN", "SCHOOL_ADMIN")).toBe(true);
  });
  it("stops a teacher or HOD from creating privileged accounts", () => {
    expect(canCreateRole("TEACHER", "PRINCIPAL")).toBe(false);
    expect(canCreateRole("HOD", "SCHOOL_ADMIN")).toBe(false);
  });
});

describe("canManageAccount", () => {
  it("lets only the principal or school administrator manage administrator accounts", () => {
    expect(canManageAccount("DEPUTY_PRINCIPAL", "PRINCIPAL")).toBe(false);
    expect(canManageAccount("DEPUTY_PRINCIPAL", "SCHOOL_ADMIN")).toBe(false);
    expect(canManageAccount("DIRECTOR_OF_STUDIES", "PRINCIPAL")).toBe(false);
    expect(canManageAccount("PRINCIPAL", "SCHOOL_ADMIN")).toBe(true);
    expect(canManageAccount("SCHOOL_ADMIN", "PRINCIPAL")).toBe(true);
    expect(canManageAccount("SUPER_ADMIN", "PRINCIPAL")).toBe(true);
  });
  it("lets leadership manage everyone else", () => {
    expect(canManageAccount("DEPUTY_PRINCIPAL", "TEACHER")).toBe(true);
    expect(canManageAccount("DEPUTY_PRINCIPAL", "BURSAR")).toBe(true);
    expect(canManageAccount("DEPUTY_PRINCIPAL", "DEPUTY_PRINCIPAL")).toBe(true);
  });
});
