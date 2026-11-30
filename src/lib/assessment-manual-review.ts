import { EvaluationSchema, type AssessmentEvaluation, type AssessmentRecord, type SubmissionRecord } from "./assessments-shared";

export interface ManualQuestionScore { questionId: string; score: number }

/** Preserve the exact submitted text, including chosen options and line breaks. */
export function submittedAnswers(text: string): Map<number, string> {
  const result = new Map<number, string>();
  for (const block of text.replace(/\r\n?/g, "\n").split(/\n+(?=Pregunta \d+: )/)) {
    const match = block.match(/^Pregunta (\d+): [\s\S]*?\nRespuesta: ([\s\S]*)$/);
    if (match?.[1] && match[2] !== undefined) result.set(Number(match[1]), match[2].trim());
  }
  return result;
}

export function reviewQuestions(assessment: AssessmentRecord, submission: SubmissionRecord) {
  const originals = submittedAnswers(submission.extractedText ?? "");
  return assessment.questions.map((question, index) => {
    const answer = submission.evaluation?.answers.find((item) => item.questionId === question.id);
    return {
      question,
      answer,
      original: originals.get(index + 1) ?? null,
      score: Math.min(question.maxPoints, Math.max(0, answer?.score ?? 0)),
    };
  });
}

export function manualTotals(assessment: AssessmentRecord, scanned: boolean, handwritingScore: number, scores: number[]) {
  const available = assessment.questions.reduce((sum, question) => sum + question.maxPoints, 0);
  const contentScore = available > 0 ? scores.reduce((sum, value) => sum + value, 0) / available * assessment.maxScore : 0;
  const weight = scanned ? assessment.handwritingWeightPct / 100 : 0;
  const score = contentScore * (1 - weight) + Math.max(0, Math.min(100, handwritingScore)) / 100 * assessment.maxScore * weight;
  return { contentScore: Math.round(contentScore * 100) / 100, score: Math.round(score * 100) / 100 };
}

export function applyManualReview(
  assessment: AssessmentRecord,
  submission: SubmissionRecord,
  changes: ManualQuestionScore[],
  review: { reviewerId: string; reviewedAt: string; note: string },
): AssessmentEvaluation {
  if (assessment.questions.length === 0) throw new Error("La prueba no tiene preguntas.");
  const byId = new Map(changes.map((item) => [item.questionId, item.score]));
  if (byId.size !== changes.length || changes.length !== assessment.questions.length) {
    throw new Error("Puntúa todas las preguntas, sin duplicarlas.");
  }
  const previous = submission.evaluation ?? EvaluationSchema.parse({ maxScore: assessment.maxScore });
  const answers = reviewQuestions(assessment, submission).map(({ question, answer, original }) => {
    const score = byId.get(question.id);
    if (score === undefined || !Number.isFinite(score) || score < 0 || score > question.maxPoints) {
      throw new Error(`La puntuación de cada pregunta debe estar entre 0 y ${question.maxPoints}.`);
    }
    return {
      questionId: question.id, question: question.prompt,
      answerSummary: original ?? "", strengths: [], gaps: [], evidence: "",
      expectedAnswer: question.correctAnswer || question.keyElements.join("; "),
      explanation: "", feedback: "", nextStep: "",
      ...answer,
      score, maxPoints: question.maxPoints,
      verdict: score > 0 ? (score >= question.maxPoints ? "correct" as const : "partial" as const)
        : original === "(sin responder)" || answer?.verdict === "unanswered" ? "unanswered" as const : "incorrect" as const,
    };
  });
  const totals = manualTotals(assessment, submission.pages.length > 0, previous.handwritingScore, answers.map((item) => item.score));
  const contentPct = assessment.maxScore > 0 ? totals.contentScore / assessment.maxScore * 100 : 0;
  return {
    ...previous, ...totals, maxScore: assessment.maxScore, answers,
    breakdown: previous.breakdown.map((dimension) => dimension.key === "handwriting" ? dimension : {
      ...dimension, score: contentPct,
      contribution: Math.round(contentPct / 100 * dimension.weightPct / 100 * assessment.maxScore * 100) / 100,
      justification: "Puntuación de contenido actualizada mediante corrección manual por pregunta.", evidence: [],
    }),
    manualReview: {
      ...review,
      originalScore: previous.manualReview?.originalScore ?? previous.score,
      originalAnswers: previous.manualReview?.originalAnswers ?? previous.answers.map((item) => ({ questionId: item.questionId, score: item.score })),
    },
  };
}