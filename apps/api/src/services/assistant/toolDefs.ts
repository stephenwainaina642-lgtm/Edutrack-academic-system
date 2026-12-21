/**
 * What the school assistant can look at. Every tool is read-only and works on the caller's own school:
 * the school id comes from the signed-in account, never from the model, so a prompt cannot reach
 * another school's data. Tools return plain JSON for the model to reason over.
 */
export interface ToolDef {
  name: string;
  description: string;
  input_schema: { type: "object"; properties: Record<string, unknown>; required?: string[] };
}

export const TOOL_DEFS: ToolDef[] = [
  {
    name: "school_snapshot",
    description:
      "Overview of the school: curriculum, pass mark, learners by class and gender, records missing details, examinations still being marked, and the latest published results (overall, by class, by gender, by subject, grade distribution and the trend over recent examinations). Start here for broad questions.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "list_exams",
    description: "Lists the school's examinations with their ids, class, term and stage (DRAFT, OPEN, MARKING, VALIDATED, PUBLISHED, CLOSED). Use it to find an examination id.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "exam_results",
    description:
      "Detailed results for one examination: mean, pass rate, subject means, girls and boys, grade distribution, and the strongest and weakest learners by name. Only meaningful once marks exist.",
    input_schema: {
      type: "object",
      properties: {
        examId: { type: "string", description: "An examination id from list_exams." },
        top: { type: "integer", description: "How many top and bottom learners to list (1 to 15, default 5)." },
      },
      required: ["examId"],
    },
  },
  {
    name: "learners_needing_support",
    description: "Learners in one examination whose mean is below a threshold, with their weakest subjects. Defaults to the school's own support threshold.",
    input_schema: {
      type: "object",
      properties: {
        examId: { type: "string" },
        threshold: { type: "number", description: "Mean percent below which a learner is listed. Defaults to the school's setting." },
        limit: { type: "integer", description: "Maximum learners to list (default 15, up to 40)." },
      },
      required: ["examId"],
    },
  },
  {
    name: "subject_trend",
    description: "How one subject has done across the most recent published examinations (mean and number of learners for each).",
    input_schema: {
      type: "object",
      properties: { subject: { type: "string", description: "Subject name or code, for example Mathematics or 121." } },
      required: ["subject"],
    },
  },
  {
    name: "learner_record",
    description: "Looks up a learner by admission number or name and returns their results across published examinations. If several learners match, lists them so the user can say which.",
    input_schema: {
      type: "object",
      properties: { query: { type: "string", description: "Admission number or part of the name." } },
      required: ["query"],
    },
  },
];

const MAX_RESULT_CHARS = 14000;

/** Keeps a tool result to a size the model can use, saying so when something was cut. */
export function clip(value: unknown, max = MAX_RESULT_CHARS): string {
  const text = JSON.stringify(value);
  return text.length <= max ? text : `${text.slice(0, max)}... [result shortened to fit; ask a narrower question for the rest]`;
}

