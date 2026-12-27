"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  fetchClubDiagnostic,
  fetchIndividualPlayerDevelopment,
  fetchIndividualSquadPlanning,
  fetchIndividualTrainingHistory,
  syncSokker,
  type ActiveClubInfo,
  type IndividualPlayerDevelopment,
  type IndividualSquadPlanning
} from "@/api";
import type {
  DashboardStatus,
  ImportResponse,
  PlayerDevelopment,
  SquadPlanningBundle,
  TrainingPageData
} from "@/app/types";
import { AppShell } from "@/components/AppShell";
import { PlayerDetail } from "@/components/PlayerDetail";
import type { SokkerImportCredentials } from "@/components/SokkerImporterForm/types";
import { pathForMainView } from "@/app/routing";
import { useAuth, markSessionAsServerValidated } from "@/context/AuthContext";
import { useClub } from "@/context/ClubContext";
import { AuthScreen } from "@/components/Auth/AuthScreen";
import type { ServerSessionUser } from "@/lib/session";

interface PlayerDetailClientViewProps {
  id: string;
  initialServerUser: ServerSessionUser | null;
  initialClub: ActiveClubInfo | null;
}

export function PlayerDetailClientView({
  id,
  initialServerUser,
  initialClub
}: PlayerDetailClientViewProps) {
  const { user, loading: authLoading } = useAuth();
  const { club: clientClub, refreshClub, hydrateClub } = useClub();
  const router = useRouter();

  // If server validated user session, inform AuthContext to avoid duplicate CSR /api/user/session call
  if (initialServerUser && typeof window !== "undefined") {
    markSessionAsServerValidated();
  }

  // Hydrate client club context from SSR if provided and not yet hydrated
  useEffect(() => {
    if (initialClub) {
      hydrateClub(initialClub);
    }
  }, [initialClub, hydrateClub]);

  // If client club hasn't loaded yet, fall back to initial server-rendered club
  const activeClub = clientClub ?? initialClub;

  const [isSokkerImportOpen, setIsSokkerImportOpen] = useState(false);
  const currency = activeClub?.currency ?? null;
  const clubId = activeClub?.id ?? (activeClub?.clubId ? String(activeClub.clubId) : null);
  const [playerDevelopment, setPlayerDevelopment] = useState<PlayerDevelopment | null>(null);
  const [playerRole, setPlayerRole] = useState<IndividualPlayerDevelopment["role"]>(null);
  const [trainingRecommendation, setTrainingRecommendation] =
    useState<IndividualPlayerDevelopment["trainingRecommendation"]>(null);
  const [potential, setPotential] = useState<IndividualSquadPlanning["potential"]>(null);
  const [squadPlanning, setSquadPlanning] = useState<
    Pick<SquadPlanningBundle, "assessment"> | null
  >(null);
  const [trainingStatus, setTrainingStatus] = useState<DashboardStatus>("idle");
  const [isPlanningLoading, setIsPlanningLoading] = useState(false);
  const [isHistoryLoading, setIsHistoryLoading] = useState(false);
  const [training, setTraining] = useState<TrainingPageData | null>(null);
  const [trainingDiagnostic, setTrainingDiagnostic] = useState<ImportResponse["diagnostic"]>(null);

  // Consider authenticated if either the client has a user or server validated the session
  const isAuthenticated = Boolean(user || initialServerUser);

  const loadVersion = useRef(0);

  const loadPlayerData = useCallback(async () => {
    const version = ++loadVersion.current;
    const isCurrentLoad = () => version === loadVersion.current;
    setTrainingStatus("loading");
    setIsPlanningLoading(true);
    setIsHistoryLoading(true);
    setPotential(null);
    setTraining(null);

    const playerData = fetchIndividualPlayerDevelopment(id)
      .then((result) => {
        if (!isCurrentLoad()) return;
        setPlayerDevelopment(result.development);
        setPlayerRole(result.role);
        setTrainingRecommendation(result.trainingRecommendation);
        setTraining((current) => ({
          snapshotId: result.development.observed.latestSnapshotId,
          snapshotDate: result.development.observed.latestSnapshotDate,
          configuration: null,
          players: result.player ? [result.player] : [],
          history: current?.history ?? []
        }));
        setTrainingStatus("ready");
      })
      .catch(() => {
        if (!isCurrentLoad()) return;
        setPlayerDevelopment(null);
        setTrainingRecommendation(null);
        setTraining(null);
        setTrainingStatus("error");
      });

    const planning = fetchIndividualSquadPlanning(id)
      .then(({ assessment, potential: playerPotential }) => {
        if (!isCurrentLoad()) return;
        setSquadPlanning({ assessment });
        setPotential(playerPotential);
      })
      .catch(() => {
        if (isCurrentLoad()) {
          setSquadPlanning(null);
          setPotential(null);
        }
      })
      .finally(() => {
        if (isCurrentLoad()) setIsPlanningLoading(false);
      });

    const history = fetchIndividualTrainingHistory(id)
      .then((reports) => {
        if (!isCurrentLoad()) return;
        setTraining((current) => current
          ? { ...current, history: reports }
          : { snapshotId: null, snapshotDate: null, configuration: null, players: [], history: reports });
      })
      .catch(() => {
        if (isCurrentLoad()) setTraining((current) => current ? { ...current, history: [] } : current);
      })
      .finally(() => {
        if (isCurrentLoad()) setIsHistoryLoading(false);
      });

    const diagnostics = fetchClubDiagnostic()
      .then((diagnostic) => {
        if (isCurrentLoad()) setTrainingDiagnostic(diagnostic);
      })
      .catch(() => {
        if (isCurrentLoad()) setTrainingDiagnostic(null);
      });

    await Promise.all([playerData, planning, history, diagnostics]);
  }, [id]);

  useEffect(() => {
    // If not authenticated and client auth finished loading, reset data
    if (!isAuthenticated && !authLoading) {
      setPlayerDevelopment(null);
      setTraining(null);
      setTrainingDiagnostic(null);
      setSquadPlanning(null);
      setPlayerRole(null);
      setTrainingRecommendation(null);
      setPotential(null);
      setTrainingStatus("idle");
      setIsPlanningLoading(false);
      setIsHistoryLoading(false);
      return;
    }

    if (isAuthenticated) {
      void loadPlayerData();
    }

    return () => {
      loadVersion.current += 1;
    };
  }, [isAuthenticated, authLoading, loadPlayerData]);

  const diagnosticAlertCount = useMemo(
    () =>
      (trainingDiagnostic?.findings ?? []).filter(
        (diagnostic) => diagnostic.severity === "high" || diagnostic.severity === "medium"
      ).length,
    [trainingDiagnostic]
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
        await Promise.all([loadPlayerData(), refreshClub()]);
        setIsSokkerImportOpen(false);
      }

      return body;
    },
    [user, loadPlayerData, refreshClub]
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

  const handleBack = useCallback(() => {
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
    } else {
      router.push(pathForMainView("squad"));
    }
  }, [router]);

  const handleBackToSquad = useCallback(() => {
    router.push(pathForMainView("squad"));
  }, [router]);

  // If server had no user and client auth is still loading, show loading screen
  if (authLoading && !initialServerUser) {
    return (
      <div className="atlas-auth-loading-screen">
        <span className="atlas-auth-spinner" aria-hidden="true" />
        <span>Loading ATLAS...</span>
      </div>
    );
  }

  // If neither client user nor initial server user is available, render AuthScreen
  if (!user && !initialServerUser) {
    return <AuthScreen />;
  }

  return (
    <AppShell
      activeView={null}
      diagnosticAlertCount={diagnosticAlertCount}
      isSokkerImportOpen={isSokkerImportOpen}
      navigationKey={`/player/${id}`}
      onViewChange={handleViewChange}
      onCloseSokkerImport={() => setIsSokkerImportOpen(false)}
      onOpenSokkerImport={() => setIsSokkerImportOpen(true)}
      onSokkerImport={handleSokkerImport}
    >
      <PlayerDetail
        clubId={clubId}
        currency={currency}
        development={playerDevelopment}
        onBack={handleBack}
        onBackToSquad={handleBackToSquad}
        playerId={id}
        squadPlanning={squadPlanning}
        playerRole={playerRole}
        trainingRecommendation={trainingRecommendation}
        potential={potential}
        isPlanningLoading={isPlanningLoading}
        isHistoryLoading={isHistoryLoading}
        training={training}
        trainingDiagnostic={trainingDiagnostic}
        trainingStatus={trainingStatus}
        onTargetUpdated={loadPlayerData}
      />
    </AppShell>
  );
}
