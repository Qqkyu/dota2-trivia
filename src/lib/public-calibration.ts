import { translatorFor } from "@/i18n/server";
import type { Locale, MessageKey, MessageVars } from "@/i18n/types";
import { CALIBRATION_MIN_SAMPLE, type ReportCounts } from "@/lib/calibration";
import type { CalibrationRecord, CalibrationSnapshot } from "@/lib/calibration-data";
import { GAME_CATALOGS } from "@/lib/game-catalogs";
import { localizeQuestion } from "@/lib/question-locale";
import type { QuestionReviewStatus } from "@/lib/question-review";
import type { QuestionKind, RoundGame, TriviaCategory, TriviaQuestion } from "@/lib/trivia";

export interface PublicCalibrationSignal {
  status: "collecting" | "reported";
  label: string;
  recommendation: string;
  adviceKey: MessageKey;
  adviceVars?: MessageVars;
  accuracy: null;
  sampleReady: false;
  expectedMinimum: number;
  expectedMaximum: number;
  reportTotal: number;
  priority: number;
}

export interface PublicCalibrationRecord {
  questionId: string;
  questionRevision: string;
  prompt: string;
  eyebrow: string;
  kind: QuestionKind;
  category: TriviaCategory;
  game: RoundGame;
  difficulty: 1 | 2 | 3;
  counts: [0, 0, 0, 0];
  total: number;
  correct: 0;
  reports: ReportCounts;
  reportTotal: number;
  signal: PublicCalibrationSignal;
  review: { status: QuestionReviewStatus; storedState: null; updatedAt: 0 };
  updatedAt: number;
}

export interface PublicCalibrationSnapshot {
  generatedAt: number;
  gameId: CalibrationSnapshot["gameId"];
  gameLabel: string;
  contentVersion: string;
  contentLabel: string;
  patch: string;
  totals: CalibrationSnapshot["totals"];
  records: PublicCalibrationRecord[];
}

function publicSignal(record: CalibrationRecord): PublicCalibrationSignal {
  const { signal } = record;
  const reported = signal.status === "reported";
  return {
    status: reported ? "reported" : "collecting",
    label: reported ? signal.label : "Collecting",
    recommendation: reported ? signal.recommendation : "Collect more answers before calibration.",
    adviceKey: reported ? signal.adviceKey : "calibration.advice.collectMore",
    adviceVars: reported ? signal.adviceVars : undefined,
    accuracy: null,
    sampleReady: false,
    expectedMinimum: signal.expectedMinimum,
    expectedMaximum: signal.expectedMaximum,
    reportTotal: record.reportTotal,
    priority: reported ? signal.priority : 0,
  };
}

function publicReviewStatus(record: CalibrationRecord): QuestionReviewStatus {
  const { storedState, reportTotalAtReview } = record.review;
  if (storedState === "quarantined" || storedState === "open") return storedState;
  if (record.reportTotal > (storedState === "reviewed" ? reportTotalAtReview : 0)) return "open";
  return storedState === "reviewed" ? "reviewed" : "unreviewed";
}

function publicRecord(
  record: CalibrationRecord,
  question: TriviaQuestion | undefined,
  locale: Locale,
  spellLink: string,
): PublicCalibrationRecord {
  const text = question ? localizeQuestion(question, locale) : record;
  const hidesAbility = record.game === "spell-link" || record.kind === "spell-owner";
  return {
    questionId: record.questionRevision,
    questionRevision: record.questionRevision,
    prompt: text.prompt,
    eyebrow: hidesAbility ? spellLink : text.eyebrow,
    kind: record.kind,
    category: record.category,
    game: record.game,
    difficulty: record.difficulty,
    counts: [0, 0, 0, 0],
    total: record.total,
    correct: 0,
    reports: {
      incorrect: record.reports.incorrect,
      outdated: record.reports.outdated,
      ambiguous: record.reports.ambiguous,
      unclear: record.reports.unclear,
    },
    reportTotal: record.reportTotal,
    signal: publicSignal(record),
    review: { status: publicReviewStatus(record), storedState: null, updatedAt: 0 },
    updatedAt: record.updatedAt,
  };
}

const REVIEW_ORDER: Record<QuestionReviewStatus, number> = { open: 0, quarantined: 1, reviewed: 2, unreviewed: 2 };

export function publicCalibrationSnapshot(snapshot: CalibrationSnapshot, locale: Locale): PublicCalibrationSnapshot {
  const spellLink = translatorFor(locale)("question.spellLink");
  const questions = new Map(GAME_CATALOGS[snapshot.gameId].questions.map((question) => [question.id, question]));
  const records = snapshot.records
    .map((record) => publicRecord(record, questions.get(record.questionId), locale, spellLink))
    .sort(
      (left, right) =>
        REVIEW_ORDER[left.review.status] - REVIEW_ORDER[right.review.status] ||
        right.signal.priority - left.signal.priority ||
        right.reportTotal - left.reportTotal ||
        right.total - left.total ||
        left.prompt.localeCompare(right.prompt) ||
        left.questionRevision.localeCompare(right.questionRevision),
    );
  return {
    generatedAt: snapshot.generatedAt,
    gameId: snapshot.gameId,
    gameLabel: snapshot.gameLabel,
    contentVersion: snapshot.contentVersion,
    contentLabel: snapshot.contentLabel,
    patch: snapshot.patch,
    totals: {
      questions: records.length,
      sampled: records.filter((record) => record.total >= CALIBRATION_MIN_SAMPLE).length,
      answered: records.filter((record) => record.total > 0).length,
      answers: records.reduce((total, record) => total + record.total, 0),
      reports: records.reduce((total, record) => total + record.reportTotal, 0),
      attention: records.filter((record) => record.signal.status === "reported").length,
      reviewQueue: records.filter((record) => record.review.status === "open").length,
      reviewed: records.filter((record) => record.review.status === "reviewed").length,
      quarantined: records.filter((record) => record.review.status === "quarantined").length,
    },
    records,
  };
}
