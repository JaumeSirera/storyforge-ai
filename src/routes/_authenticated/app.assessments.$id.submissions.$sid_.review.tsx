import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getSubmission, saveManualReview } from "@/lib/assessments.functions";
import { manualTotals, reviewQuestions } from "@/lib/assessment-manual-review";
import { QUESTION_TYPE_LABELS, type AssessmentRecord, type SubmissionRecord } from "@/lib/assessments-shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { ArrowLeft, Save, Loader2 } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/app/assessments/$id/submissions/$sid_/review")({
  head: () => ({ meta: [
    { title: "Corrección manual por pregunta | Xandralyze" },
    { name: "description", content: "Revisa las respuestas del aspirante, ajusta los puntos por pregunta y guarda la calificación revisada." },
    { property: "og:title", content: "Corrección manual por pregunta | Xandralyze" },
    { property: "og:description", content: "Preguntas, respuestas y puntuaciones para la revisión del evaluador." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: ManualReviewPage,
});

function ManualReviewPage() {
  const { id, sid } = Route.useParams();
  const get = useServerFn(getSubmission);
  const query = useQuery({ queryKey: ["assessment-submission", sid], queryFn: () => get({ data: { id: sid } }) });
  if (query.isPending) return <p className="text-muted-foreground">Cargando respuestas…</p>;
  if (query.isError) return <div role="alert" className="space-y-3"><p>{query.error.message}</p><Button onClick={() => void query.refetch()}>Reintentar</Button></div>;
  const { assessment, submission, permissions } = query.data;
  if (submission.assessmentId !== id) return <p>Entrega no encontrada.</p>;
  if (!permissions.canGrade) return <p>No tienes permiso para corregir esta entrega.</p>;
  return <ReviewEditor key={`${sid}:${submission.gradedAt}`} assessment={assessment} submission={submission} />;
}

function ReviewEditor({ assessment, submission }: { assessment: AssessmentRecord; submission: SubmissionRecord }) {
  const rows = reviewQuestions(assessment, submission);
  const [scores, setScores] = useState(() => rows.map((row) => String(row.score)));
  const [note, setNote] = useState(submission.evaluation?.manualReview?.note ?? "");
  const save = useServerFn(saveManualReview);
  const qc = useQueryClient();
  const numericScores = scores.map((score) => score.trim() === "" ? NaN : Number(score));
  const valid = rows.length > 0 && rows.every((row, index) => {
    const value = numericScores[index];
    return value !== undefined && Number.isFinite(value) && value >= 0 && value <= row.question.maxPoints;
  });
  const totals = manualTotals(assessment, submission.pages.length > 0, submission.evaluation?.handwritingScore ?? 0, numericScores);
  const changed = rows.some((row, index) => Number(scores[index]) !== row.score) || note !== (submission.evaluation?.manualReview?.note ?? "") || !submission.evaluation;
  const mutation = useMutation({
    mutationFn: () => save({ data: {
      id: submission.id, gradedAt: submission.gradedAt, note,
      scores: rows.map((row, index) => ({ questionId: row.question.id, score: Number(scores[index]) })),
    } }),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["assessment-submission", submission.id] }),
        qc.invalidateQueries({ queryKey: ["assessment", assessment.id] }),
      ]);
      toast.success("Corrección manual guardada");
    },
    onError: (error: Error) => toast.error(error.message),
  });
  const hasUnstructuredText = rows.some((row) => row.original === null);
  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <header className="space-y-3">
        <Button variant="ghost" asChild className="px-0">
          <Link to="/app/assessments/$id/submissions/$sid" params={{ id: assessment.id, sid: submission.id }}>
            <ArrowLeft className="mr-2 h-4 w-4" /> Volver al informe
          </Link>
        </Button>
        <h1 className="text-2xl font-bold">Corrección manual</h1>
        <p className="font-medium break-words">{submission.candidateName}{submission.candidateIdentifier ? ` · ${submission.candidateIdentifier}` : ""}</p>
        <p className="text-sm text-muted-foreground break-words">{assessment.title}</p>
        {submission.evaluation?.manualReview && <Badge variant="secondary">Revisada manualmente</Badge>}
      </header>

      {hasUnstructuredText && submission.extractedText && (
        <details className="border-y border-border py-4">
          <summary className="cursor-pointer font-medium">Texto completo de la entrega</summary>
          <p className="mt-3 whitespace-pre-wrap break-words text-sm">{submission.extractedText}</p>
        </details>
      )}

      <form className="space-y-6" onSubmit={(event) => { event.preventDefault(); if (valid && !mutation.isPending) mutation.mutate(); }}>
        <div className="divide-y divide-border border-y border-border">
          {rows.map((row, index) => {
            const value = numericScores[index];
            const invalid = value === undefined || !Number.isFinite(value) || value < 0 || value > row.question.maxPoints;
            const originalScore = submission.evaluation?.manualReview
              ? submission.evaluation.manualReview.originalAnswers.find((item) => item.questionId === row.question.id)?.score
              : row.answer?.score;
            return (
              <section key={row.question.id} className="py-6 space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-semibold">Pregunta {index + 1}</h2>
                  <Badge variant="outline">{QUESTION_TYPE_LABELS[row.question.type]}</Badge>
                </div>
                <p className="whitespace-pre-wrap break-words font-medium">{row.question.prompt}</p>
                <div className="bg-muted p-4 space-y-2">
                  <h3 className="text-sm font-semibold">{row.original !== null ? "Respuesta del aspirante" : "Fragmento identificado por la IA"}</h3>
                  <p className="whitespace-pre-wrap break-words text-sm">{row.original ?? (row.answer?.answerSummary || "No hay una respuesta separada para esta pregunta. Consulta el texto completo o las páginas del informe.")}</p>
                </div>
                {(row.answer?.expectedAnswer || row.question.correctAnswer || row.question.keyElements.length > 0) && (
                  <div className="text-sm space-y-1">
                    <h3 className="font-semibold">Respuesta esperada</h3>
                    <p className="whitespace-pre-wrap break-words text-muted-foreground">{row.answer?.expectedAnswer || row.question.correctAnswer || row.question.keyElements.join("; ")}</p>
                  </div>
                )}
                {row.answer?.explanation && <p className="text-sm text-muted-foreground break-words">Valoración de la IA: {row.answer.explanation}</p>}
                <div className="flex flex-wrap items-end gap-4">
                  <div className="space-y-2">
                    <label htmlFor={`score-${index}`} className="text-sm font-medium">Puntuación · máximo {row.question.maxPoints}</label>
                    <Input id={`score-${index}`} type="number" inputMode="decimal" min={0} max={row.question.maxPoints} step="any" required
                      className="w-32" value={scores[index] ?? ""} aria-invalid={invalid}
                      disabled={mutation.isPending || submission.status === "grading"}
                      onChange={(event) => setScores((previous) => previous.map((score, position) => position === index ? event.target.value : score))} />
                  </div>
                  <span className="text-sm text-muted-foreground pb-2">{originalScore === undefined ? "Sin puntuación de la IA" : `IA: ${originalScore} / ${row.question.maxPoints}`}</span>
                </div>
                {invalid && <p role="alert" className="text-sm text-destructive">Introduce un número entre 0 y {row.question.maxPoints}.</p>}
              </section>
            );
          })}
        </div>

        <div className="space-y-2">
          <label htmlFor="review-note" className="font-medium text-sm">Observaciones de la revisión (opcional)</label>
          <Textarea id="review-note" value={note} onChange={(event) => setNote(event.target.value)} rows={3} maxLength={4000} disabled={mutation.isPending} />
        </div>
        <footer className="border-t border-border pt-5 space-y-4">
          <div className="flex flex-wrap justify-between items-center gap-4">
            <div>
              <p className="text-sm text-muted-foreground">Nota final revisada</p>
              <p className="text-2xl font-bold text-primary">{valid ? totals.score.toFixed(2) : "—"} <span className="text-base text-muted-foreground">/ {assessment.maxScore}</span></p>
            </div>
            <Button type="submit" disabled={!valid || !changed || mutation.isPending || submission.status === "grading"}>
              {mutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
              {mutation.isPending ? "Guardando…" : "Guardar corrección"}
            </Button>
          </div>
          {submission.pages.length > 0 && <p className="text-sm text-muted-foreground">Contenido {100 - assessment.handwritingWeightPct}% · grafismo {assessment.handwritingWeightPct}% (se conserva la valoración del grafismo).</p>}
          <p className="text-sm text-muted-foreground">La calificación quedará pendiente de aprobación. Los comentarios de la IA se conservan sin regenerarlos.</p>
          {submission.status === "grading" && <p role="status">Espera a que termine la corrección en curso.</p>}
          {mutation.isError && <p role="alert" className="text-destructive text-sm">{mutation.error.message}</p>}
        </footer>
      </form>
    </div>
  );
}