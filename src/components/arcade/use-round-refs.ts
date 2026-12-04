import { useRef } from "react";
import { type PublicArcadeQuestion } from "@/lib/public-question-contract";
import { type GamePhase } from "./shared";

export function useRoundRefs() {
  const phaseRef = useRef<GamePhase>("lobby");

  const currentQuestionRef = useRef<PublicArcadeQuestion | null>(null);

  const roundIdRef = useRef("");

  return { phaseRef, currentQuestionRef, roundIdRef };
}
