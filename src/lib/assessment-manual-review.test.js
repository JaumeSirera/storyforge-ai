import { expect, test } from "bun:test";
import { applyManualReview, manualTotals, reviewQuestions, submittedAnswers } from "./assessment-manual-review";
import { EvaluationSchema, QuestionSchema } from "./assessments-shared";

const assessment = { maxScore: 10, handwritingWeightPct: 15, questions: [
  QuestionSchema.parse({ id: "q1", prompt: "Pregunta uno", maxPoints: 2 }),
  QuestionSchema.parse({ id: "q2", prompt: "Pregunta dos", maxPoints: 3 }),
] };
const submission = { pages: [], extractedText: "Pregunta 1: Pregunta uno\nRespuesta: Opción elegida: B\nTexto exacto\n\nPregunta 2: Pregunta dos\nRespuesta: (sin responder)",
  evaluation: EvaluationSchema.parse({ score: 2, answers: [{ questionId: "q2", score: 1 }, { questionId: "q1", score: 0 }] }) };
const reviewer = { reviewerId: "teacher", reviewedAt: "2026-11-29T10:26:00Z", note: "Corrección del razonamiento" };

test("muestra cada respuesta original sin perder las opciones ni los saltos de línea", () => {
  expect(submittedAnswers(submission.extractedText).get(1)).toBe("Opción elegida: B\nTexto exacto");
  expect(reviewQuestions(assessment, submission)[0].score).toBe(0);
  expect(reviewQuestions(assessment, submission)[1].original).toBe("(sin responder)");
});
test("separa las respuestas cuando el formulario usa saltos de línea de Windows", () => {
  const answers = submittedAnswers(submission.extractedText.replaceAll("\n", "\r\n"));
  expect(answers.get(1)).toBe("Opción elegida: B\nTexto exacto");
  expect(answers.get(2)).toBe("(sin responder)");
});
test("recalcula la nota con los puntos de cada pregunta para un examen digital", () => {
  const evaluation = applyManualReview(assessment, submission, [{ questionId: "q1", score: 2 }, { questionId: "q2", score: 0 }], reviewer);
  expect(evaluation.score).toBe(4);
  expect(evaluation.contentScore).toBe(4);
  expect(evaluation.answers[0].verdict).toBe("correct");
  expect(evaluation.answers[1].verdict).toBe("unanswered");
  expect(evaluation.manualReview.originalScore).toBe(2);
});
test("los exámenes en papel conservan el grafismo ponderado", () => {
  expect(manualTotals(assessment, true, 80, [2, 0])).toEqual({ contentScore: 4, score: 4.6 });
});
test("rechaza puntuaciones fuera del máximo, negativas o no numéricas", () => {
  for (const score of [3, -1, NaN, Infinity]) {
    expect(() => applyManualReview(assessment, submission, [{ questionId: "q1", score }, { questionId: "q2", score: 0 }], reviewer)).toThrow();
  }
});
test("exige todas las preguntas sin aceptar duplicados ni preguntas desconocidas", () => {
  for (const scores of [[], [{ questionId: "q1", score: 1 }], [{ questionId: "q1", score: 1 }, { questionId: "q1", score: 1 }], [{ questionId: "other", score: 1 }, { questionId: "q2", score: 1 }]]) {
    expect(() => applyManualReview(assessment, submission, scores, reviewer)).toThrow();
  }
});
test("una nueva revisión conserva la puntuación original de la IA", () => {
  const scores = [{ questionId: "q1", score: 2 }, { questionId: "q2", score: 0 }];
  const first = applyManualReview(assessment, submission, scores, reviewer);
  const next = applyManualReview(assessment, { ...submission, evaluation: first }, [{ questionId: "q1", score: 1 }, { questionId: "q2", score: 0 }], reviewer);
  expect(next.score).toBe(2);
  expect(next.manualReview.originalScore).toBe(2);
  expect(next.manualReview.originalAnswers).toEqual([{ questionId: "q2", score: 1 }, { questionId: "q1", score: 0 }]);
});
test("se puede corregir manualmente si la IA no ha generado ningún informe", () => {
  const evaluation = applyManualReview(assessment, { ...submission, evaluation: null }, [{ questionId: "q1", score: 2 }, { questionId: "q2", score: 3 }], reviewer);
  expect(evaluation.score).toBe(10);
  expect(evaluation.answers).toHaveLength(2);
});