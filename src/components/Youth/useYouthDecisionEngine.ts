import { useCallback, useEffect, useMemo, useState } from "react";

import { fetchYouthDecisionPlanning } from "@/api";
import type { RealYouthAcademyPlanning } from "@/app/types";
import type {
  YouthDecisionRecommendation,
  YouthDevelopmentOpportunity,
  YouthProspectAssessment
} from "@atlas/domain";
import {
  createYouthDecisionViewModels,
  type YouthDecisionViewModel
} from "./youth-decision-view-model";
import type { YouthDecisionPlanning } from "@atlas/application";

export interface UseYouthDecisionEngineInput {
  clubId: string | null;
  currency: string | null;
  youthAcademy: RealYouthAcademyPlanning | null;
  /** Change it to fetch the decisions again, for example after a Sokker sync. */
  dataVersion?: number;
}

export interface YouthDecisionEngineState {
  youthSchool: RealYouthAcademyPlanning["derived"]["players"];
  decisionCandidates: YouthDecisionViewModel[];
  assessments: YouthProspectAssessment[];
  opportunities: YouthDevelopmentOpportunity[];
  recommendations: YouthDecisionRecommendation[];
  isLoading: boolean;
  error: Error | null;
  status: "idle" | "loading" | "ready" | "error";
  retry: () => void;
}

export function useYouthDecisionEngine({
  clubId,
  currency,
  youthAcademy,
  dataVersion = 0
}: UseYouthDecisionEngineInput): YouthDecisionEngineState {
  const [planning, setPlanning] = useState<YouthDecisionPlanning | null>(null);
  const [status, setStatus] = useState<YouthDecisionEngineState["status"]>(
    clubId ? "loading" : "idle"
  );
  const [error, setError] = useState<Error | null>(null);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((current) => current + 1), []);

  useEffect(() => {
    let isCurrent = true;

    if (!clubId) {
      setPlanning(null);
      setError(null);
      setStatus("idle");
      return () => {
        isCurrent = false;
      };
    }

    setStatus("loading");
    setError(null);
    void fetchYouthDecisionPlanning(clubId)
      .then((nextPlanning) => {
        if (!isCurrent) return;
        setPlanning(nextPlanning);
        setStatus("ready");
      })
      .catch((nextError: unknown) => {
        if (!isCurrent) return;
        setPlanning(null);
        setStatus("error");
        setError(
          nextError instanceof Error ? nextError : new Error("Decision engine unavailable.")
        );
      });

    return () => {
      isCurrent = false;
    };
  }, [clubId, youthAcademy?.snapshotId, dataVersion, attempt]);

  const decisionCandidates = useMemo(
    () => createYouthDecisionViewModels(planning, currency),
    [currency, planning]
  );
  const candidates = planning?.candidates ?? [];

  return {
    youthSchool:
      youthAcademy?.derived.players.filter((player) => player.status !== "promoted") ?? [],
    decisionCandidates,
    assessments: candidates.map((candidate) => candidate.prospect),
    opportunities: candidates.map((candidate) => candidate.opportunity),
    recommendations: candidates.map((candidate) => candidate.recommendation),
    isLoading: status === "loading",
    error,
    status,
    retry
  };
}
