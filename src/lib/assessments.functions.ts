import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAnyAuth } from "@/lib/require-auth";
import { FEEDBACK_TONES } from "./assessments-shared";
import {
  createAssessmentHandler,
  createSubmissionHandler,
  deleteAssessmentHandler,
  deleteSubmissionHandler,
  getAssessmentHandler,
  getSubmissionHandler,
  gradeSubmissionHandler,
  reocrSubmissionHandler,
  listAssessmentsHandler,
  regenerateAssessmentHandler,
  updateAssessmentBlueprintHandler,
  validateAssessmentSourceHandler,
  validateFiles,
  saveManualReviewHandler,

} from "./assessments.server";

export const listAssessments = createServerFn({ method: "GET" })
  .middleware([requireAnyAuth])
  .handler(async ({ context }) => listAssessmentsHandler(context));

export const getAssessment = createServerFn({ method: "GET" })
  .middleware([requireAnyAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => getAssessmentHandler(data, context));

const QuestionTypeEnum = z.enum([
  "narrative",
  "single_choice",
  "multiple_choice",
  "true_false",
  "numeric",
  "oral",
]);

const QuestionInput = z.object({
  id: z.string().max(40).default(""),
  prompt: z.string().max(2000).default(""),
  type: QuestionTypeEnum.default("narrative"),
  maxPoints: z.number().min(0).max(100).default(1),
  keyElements: z.array(z.string().max(400)).max(20).default([]),
  options: z
    .array(z.object({ id: z.string().max(8).default(""), text: z.string().max(600).default("") }))
    .max(8)
    .default([]),
  correctOptionIds: z.array(z.string().max(8)).max(8).default([]),
  correctAnswer: z.string().max(400).default(""),
  explanation: z.string().max(1000).default(""),
});

export const createAssessment = createServerFn({ method: "POST" })
  .middleware([requireAnyAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        title: z.string().trim().min(1).max(160),
        prompt: z.string().trim().max(4000).optional(),
        areaKey: z.string().trim().max(80).nullable().optional(),
        maxScore: z.number().min(1).max(100).default(10),
        handwritingWeightPct: z.number().min(0).max(50).default(15),
        timeLimitMin: z.number().min(1).max(600).nullable().optional(),
        feedbackTone: z.enum(FEEDBACK_TONES).default("formativo"),
        questionCount: z.number().min(1).max(30).default(4),
        generate: z.boolean().default(true),
        subject: z.string().trim().max(40).nullable().optional(),
        questionTypes: z.array(QuestionTypeEnum).min(1).max(6).default(["narrative"]),
        sourceText: z.string().trim().max(200000).nullable().optional(),
        allowOutsideSource: z.boolean().default(false),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => createAssessmentHandler(data, context));

export const regenerateAssessment = createServerFn({ method: "POST" })
  .middleware([requireAnyAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        prompt: z.string().trim().min(10).max(4000),
        questionCount: z.number().min(1).max(30).default(4),
        subject: z.string().trim().max(40).nullable().optional(),
        questionTypes: z.array(QuestionTypeEnum).max(5).default([]),
        sourceText: z.string().trim().max(200000).nullable().optional(),
        allowOutsideSource: z.boolean().default(false),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => regenerateAssessmentHandler(data, context));

export const updateAssessmentBlueprint = createServerFn({ method: "POST" })
  .middleware([requireAnyAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        instructions: z.string().max(4000).optional(),
        maxScore: z.number().min(1).max(100).optional(),
        handwritingWeightPct: z.number().min(0).max(50).optional(),
        timeLimitMin: z.number().min(0).max(600).nullable().optional(),
        feedbackTone: z.enum(FEEDBACK_TONES).optional(),
        questions: z.array(QuestionInput).max(40).optional(),

        rubric: z
          .array(
            z.object({
              id: z.string().max(40).default(""),
              name: z.string().max(160).default(""),
              description: z.string().max(1000).default(""),
              weightPct: z.number().min(0).max(100).default(0),
              levels: z
                .array(
                  z.object({
                    label: z.string().max(80).default(""),
                    descriptor: z.string().max(600).default(""),
                    pct: z.number().min(0).max(100).default(0),
                  }),
                )
                .max(8)
                .default([]),
            }),
          )
          .max(15)
          .optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => updateAssessmentBlueprintHandler(data, context));

export const deleteAssessment = createServerFn({ method: "POST" })

  .middleware([requireAnyAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => deleteAssessmentHandler(data, context));

export const createSubmission = createServerFn({ method: "POST" })
  .middleware([requireAnyAuth])
  .inputValidator((input: unknown) => {
    if (!(input instanceof FormData)) throw new Error("FormData requerido");
    const assessmentId = z.string().uuid().parse(String(input.get("assessmentId") ?? ""));
    const candidateName = z.string().trim().min(1).max(160).parse(String(input.get("candidateName") ?? ""));
    const candidateIdentifier = String(input.get("candidateIdentifier") ?? "").trim() || null;
    const sourceKind = z.enum(["handwritten", "digital"]).parse(String(input.get("sourceKind") ?? "handwritten"));
    const typedText = String(input.get("typedText") ?? "");
    const files = input.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
    if (files.length === 0 && !typedText.trim()) {
      throw new Error("Adjunta al menos una página o pega el texto de la entrega.");
    }
    validateFiles(files);
    return { assessmentId, candidateName, candidateIdentifier, sourceKind, typedText, files };
  })
  .handler(async ({ data, context }) => createSubmissionHandler(data, context));

export const getSubmission = createServerFn({ method: "GET" })
  .middleware([requireAnyAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => getSubmissionHandler(data, context));

export const gradeSubmission = createServerFn({ method: "POST" })
  .middleware([requireAnyAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => gradeSubmissionHandler(data, context));

export const saveManualReview = createServerFn({ method: "POST" })
  .middleware([requireAnyAuth])
  .inputValidator((input: unknown) => z.object({
    id: z.string().uuid(),
    scores: z.array(z.object({ questionId: z.string().max(40), score: z.number().min(0).max(100) })).min(1).max(40),
    note: z.string().trim().max(4000).default(""),
    gradedAt: z.string().nullable(),
  }).parse(input))
  .handler(async ({ data, context }) => saveManualReviewHandler(data, context));

export const deleteSubmission = createServerFn({ method: "POST" })
  .middleware([requireAnyAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => deleteSubmissionHandler(data, context));

export const validateAssessmentSource = createServerFn({ method: "POST" })
  .middleware([requireAnyAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => validateAssessmentSourceHandler(data, context));

export const reocrSubmission = createServerFn({ method: "POST" })
  .middleware([requireAnyAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        replaceText: z.boolean().optional(),
        hint: z.string().max(500).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => reocrSubmissionHandler(data, context));
