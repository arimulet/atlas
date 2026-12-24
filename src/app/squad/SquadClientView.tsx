"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  fetchClubDiagnostic,
  fetchMarketValue,
  fetchSquadPlayers,
  resetSquadRoleAssignment,
  saveSquadRoleAssignment,
  syncSokker,
  type ActiveClubInfo
} from "@/api";
import type { ElitePlan } from "@atlas/domain";
import type {
  DashboardStatus,
  ImportResponse,
  PlayerDevelopment,
  SquadPlanningBundle,
  SquadRole,
  TrainingPageData,
  WeeklyTrainingIntelligence
} from "@/app/types";
import { AppShell } from "@/components/AppShell";
import { MarketValue } from "@/app/features/marketValue/MarketValue";
import { Squad } from "@/components/Squad";
import type { SquadPlanningAssessmentPreview } from "@/components/Squad/types";
import { createPlayerTrainingProjectionSummaries } from "@/app/view-models/player-detail-view-model";
import type { SokkerImportCredentials } from "@/components/SokkerImporterForm/types";
import { pathForMainView, pathForPlayerDetail } from "@/app/routing";
import { useAuth, markSessionAsServerValidated } from "@/context/AuthContext";
import { useClub } from "@/context/ClubContext";
import { AuthScreen } from "@/components/Auth/AuthScreen";
import type { ServerSessionUser } from "@/lib/session";

interface SquadClientViewProps {
  initialServerUser: ServerSessionUser | null;
  initialClub: ActiveClubInfo | null;
  isMarketValue?: boolean;
}

export function SquadClientView({
  initialServerUser,
  initialClub,
  isMarketValue = false
}: SquadClientViewProps) {
  const { user, loading: authLoading } = useAuth();
  const { club: clientClub, hydrateClub } = useClub();
  const router = useRouter();

  if (initialServerUser && typeof window !== "undefined") {
    markSessionAsServerValidated();
  }

  useEffect(() => {
    if (initialClub) {
      hydrateClub(initialClub);
    }
  }, [initialClub, hydrateClub]);

  const activeClub = clientClub ?? initialClub;
  const currency = activeClub?.currency ?? null;

  const [isSokkerImportOpen, setIsSokkerImportOpen] = useState(false);
  const [playerDevelopment, setPlayerDevelopment] = useState<PlayerDevelopment | null>(null);
  const [squadPlanningStatus, setSquadPlanningStatus] = useState<DashboardStatus>("idle");
  const [squadPlanning, setSquadPlanning] = useState<SquadPlanningAssessmentPreview | null>(null);
  const [elitePlan, setElitePlan] = useState<ElitePlan | null>(null);
  const [marketValueStatus, setMarketValueStatus] = useState<DashboardStatus>("idle");
  const [marketValuePlayers, setMarketValuePlayers] = useState<TrainingPageData["players"]>([]);
  const [marketValuePlanning, setMarketValuePlanning] = useState<Pick<
    SquadPlanningBundle,
    "assessment"
  > | null>(null);
  const [trainingStatus, setTrainingStatus] = useState<DashboardStatus>("idle");
  const [training, setTraining] = useState<TrainingPageData | null>(null);
  const [trainingDiagnostic, setTrainingDiagnostic] = useState<ImportResponse["diagnostic"]>(null);
  const [weeklyTrainingIntelligence, setWeeklyTrainingIntelligence] = useState<Pick<
    WeeklyTrainingIntelligence,
    "recommendations"
  > | null>(null);

  const isAuthenticated = Boolean(user || initialServerUser);

  const applySquadPlayersPayload = useCallback(
    (payload: Awaited<ReturnType<typeof fetchSquadPlayers>>) => {
      const { development: dev, training: train, planning, elitePlan: plan } = payload;
      setWeeklyTrainingIntelligence(
        dev.trainingRecommendations ? { recommendations: dev.trainingRecommendations } : null
      );
      setPlayerDevelopment(dev);
      setTraining(train);
      setSquadPlanning({ assessment: { depthPlayers: planning } });
      setElitePlan(plan ?? null);
      setSquadPlanningStatus("ready");
      setTrainingStatus("ready");
    },
    []
  );

  const loadSquadData = useCallback(async () => {
    void fetchClubDiagnostic()
      .then((diag) => setTrainingDiagnostic(diag))
      .catch(() => setTrainingDiagnostic(null));

    if (isMarketValue) {
      setMarketValueStatus("loading");
      try {
        const data = await fetchMarketValue();
        setMarketValuePlayers(data.players);
        setMarketValuePlanning({ assessment: data.assessment });
        setMarketValueStatus("ready");
      } catch {
        setMarketValuePlayers([]);
        setMarketValuePlanning(null);
        setMarketValueStatus("error");
      }
      return;
    }

    setTrainingStatus("loading");
    setSquadPlanningStatus("loading");
    try {
      const payload = await fetchSquadPlayers();
      applySquadPlayersPayload(payload);
    } catch {
      setPlayerDevelopment(null);
      setTraining(null);
      setSquadPlanning(null);
      setElitePlan(null);
      setSquadPlanningStatus("error");
      setTrainingDiagnostic(null);
      setWeeklyTrainingIntelligence(null);
      setTrainingStatus("error");
    }
  }, [applySquadPlayersPayload, isMarketValue]);

  useEffect(() => {
    if (!isAuthenticated && !authLoading) {
      setPlayerDevelopment(null);
      setSquadPlanning(null);
      setElitePlan(null);
      setSquadPlanningStatus("idle");
      setMarketValuePlayers([]);
      setMarketValuePlanning(null);
      setMarketValueStatus("idle");
      setTraining(null);
      setTrainingDiagnostic(null);
      setWeeklyTrainingIntelligence(null);
      setTrainingStatus("idle");
      return;
    }

    if (isAuthenticated) {
      void loadSquadData();
    }
  }, [isAuthenticated, authLoading, loadSquadData]);

  const projectionSummaries = useMemo(
    () =>
      trainingStatus === "ready"
        ? createPlayerTrainingProjectionSummaries({
            development: playerDevelopment,
            training,
            trainingDiagnostic,
            trainingStatus
          })
        : undefined,
    [playerDevelopment, training, trainingDiagnostic, trainingStatus]
  );

  const diagnosticAlertCount = useMemo(
    () =>
      (trainingDiagnostic?.findings ?? []).filter(
        (diagnostic) => diagnostic.severity === "high" || diagnostic.severity === "medium"
      ).length,
    [trainingDiagnostic]
  );

  const handleSaveSquadRole = useCallback(
    async (playerId: string, role: SquadRole | null): Promise<void> => {
      if (role === null) {
        await resetSquadRoleAssignment(playerId);
      } else {
        await saveSquadRoleAssignment(playerId, role);
      }

      try {
        const payload = await fetchSquadPlayers();
        applySquadPlayersPayload(payload);
      } catch {
        throw new Error(
          "Squad role was saved, but the updated squad planning could not be loaded."
        );
      }
    },
    [applySquadPlayersPayload]
  );

  const handleSokkerImport = useCallback(
    async (credentials: SokkerImportCredentials) => {
      const token = user ? await user.getIdToken() : undefined;
      const { response, body } = await syncSokker(credentials, token);

      if (!response.ok || body.importResult.status === "rejected") {
        const message = body.importResult.errors
          .map((error) => (error.path ? `${error.path}: ${error.message}` : error.message))
          .join(" ");

        throw new Error(message || "Failed to update data.");
      }

      if (body.importResult.clubId) {
        await loadSquadData();
        setIsSokkerImportOpen(false);
      }

      return body;
    },
    [user, loadSquadData]
  );

  const handleSelectPlayer = useCallback(
    (playerId: string) => {
      router.push(pathForPlayerDetail(playerId));
    },
    [router]
  );

  const handleViewChange = useCallback(
    (view: Parameters<typeof pathForMainView>[0]) => {
      if (typeof window !== "undefined") {
        window.location.assign(pathForMainView(view));
      } else {
        router.push(pathForMainView(view));
      }
    },
    [router]
  );

  if (authLoading && !initialServerUser) {
    return (
      <div className="atlas-auth-loading-screen">
        <span className="atlas-auth-spinner" aria-hidden="true" />
        <span>Loading ATLAS...</span>
      </div>
    );
  }

  if (!user && !initialServerUser) {
    return <AuthScreen />;
  }

  return (
    <AppShell
      activeView={isMarketValue ? "market-value" : "squad"}
      diagnosticAlertCount={diagnosticAlertCount}
      isSokkerImportOpen={isSokkerImportOpen}
      navigationKey={isMarketValue ? "/squad/market-value" : "/squad"}
      onViewChange={handleViewChange}
      onCloseSokkerImport={() => setIsSokkerImportOpen(false)}
      onOpenSokkerImport={() => setIsSokkerImportOpen(true)}
      onSokkerImport={handleSokkerImport}
    >
      {isMarketValue ? (
        <MarketValue
          players={marketValuePlayers}
          planning={marketValuePlanning}
          status={marketValueStatus}
          currency={currency}
          onSelectPlayer={handleSelectPlayer}
        />
      ) : (
        <Squad
          currency={currency}
          elitePlan={elitePlan}
          onSelectPlayer={handleSelectPlayer}
          onSaveSquadRole={handleSaveSquadRole}
          projectionSummaries={projectionSummaries}
          squadPlanning={squadPlanning}
          squadPlanningStatus={squadPlanningStatus}
          training={training}
          trainingDiagnostic={trainingDiagnostic}
          trainingStatus={trainingStatus}
          weeklyTrainingIntelligence={weeklyTrainingIntelligence}
        />
      )}
    </AppShell>
  );
}
