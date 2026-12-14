export type FinalGradeTestStatus = "siap" | "sebagian" | "tinjau" | "belum" | "kosong" | "sudah";

export type FinalGradePersonState = { finished: number; unfinished: number; finalized: boolean };

export type FinalGradeTestClassification = {
  status: FinalGradeTestStatus;
  label: string;
  detail: string;
  participants: number;
  finalized: number;
  pending: number;
  eligible: boolean;
  unfinished: number;
  multi: number;
};

export const FINAL_GRADE_STATUS_LABEL: Record<FinalGradeTestStatus, string>;
export function classifyFinalGradeTest(people: FinalGradePersonState[]): FinalGradeTestClassification;
export function describeFinalGradeStatus(
  status: FinalGradeTestStatus,
  counts: { participants: number; finalized: number; unfinished: number; multi: number },
): string;
export function isFinalGradeEligible(status: FinalGradeTestStatus): boolean;
