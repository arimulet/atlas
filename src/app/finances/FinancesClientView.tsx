"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  fetchClubDashboard,
  fetchSquadDepthAnalysis,
  fetchSquadPlanning,
  fetchSquadPlanningRecommendations,
  syncSokker,
  type ActiveClubInfo
} from "@/api";
import type {
  ClubDashboard,
  DashboardStatus,
  SquadPlanningBundle
} from "@/app/types";
import { AppShell } from "@/components/AppShell";
import { Finances } from "@/components/Finances";
import type { SokkerImportCredentials } from "@/components/SokkerImporterForm/types";
import { pathForMainView, pathForPlayerDetail } from "@/app/routing";
import { useAuth, markSessionAsServerValidated } from "@/context/AuthContext";
import { useClub } from "@/context/ClubContext";
import { AuthScreen } from "@/components/Auth/AuthScreen";
import { useFinancialStrategy } from "@/app/features/financialStrategy/useFinancialStrategy";
import type { ServerSessionUser } from "@/lib/session";

interface FinancesClientViewProps {
  initialServerUser: ServerSessionUser | null;
  initialClub: ActiveClubInfo | null;
}

export function FinancesClientView({
  initialServerUser,
  initialClub
}: FinancesClientViewProps) {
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

  const [isSokkerImportOpen, setIsSokkerImportOpen] = useState(false);
  const [status, setStatus] = useState<DashboardStatus>("idle");
  const [dashboard, setDashboard] = useState<ClubDashboard | null>(null);
  const [squadPlanning, setSquadPlanning] = useState<SquadPlanningBundle | null>(null);
  const [strategyRefreshKey, setStrategyRefreshKey] = useState(0);

  const isAuthenticated = Boolean(user || initialServerUser);

  const loadFinancesData = useCallback(async () => {
    setStatus("loading");
    try {
      const [dash, assessment, depth, recommendations] = await Promise.all([
        fetchClubDashboard(),
        fetchSquadPlanning(),
        fetchSquadDepthAnalysis(),
        fetchSquadPlanningRecommendations()
      ]);

      setDashboard(dash);
      setSquadPlanning({ assessment, depth, recommendations });
      setStatus("ready");
      return true;
    } catch {
      setDashboard(null);
      setSquadPlanning(null);
      setStatus("error");
      return false;
    }
  }, []);

  useEffect(() => {
    if (!isAuthenticated && !authLoading) {
      setDashboard(null);
      setSquadPlanning(null);
      setStatus("idle");
      return;
    }

    if (isAuthenticated) {
      void loadFinancesData();
    }
  }, [isAuthenticated, authLoading, loadFinancesData]);

  const clubId =
    dashboard?.club?.id ??
    (dashboard?.club?.clubId ? String(dashboard.club.clubId) : (activeClub?.id ?? (activeClub?.clubId ? String(activeClub.clubId) : null)));

  const financialStrategy = useFinancialStrategy({
    clubId,
    currency: dashboard?.club?.currency ?? activeClub?.currency ?? null,
    squadPlanning,
    refreshKey: strategyRefreshKey
  });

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
        setStrategyRefreshKey((key) => key + 1);
        const loaded = await loadFinancesData();
        if (!loaded) {
          throw new Error("Data updated, but unable to reload finances.");
        }
        setIsSokkerImportOpen(false);
      }

      return body;
    },
    [user, loadFinancesData]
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
      activeView="finances"
      diagnosticAlertCount={0}
      isSokkerImportOpen={isSokkerImportOpen}
      navigationKey="/finances"
      onViewChange={handleViewChange}
      onCloseSokkerImport={() => setIsSokkerImportOpen(false)}
      onOpenSokkerImport={() => setIsSokkerImportOpen(true)}
      onSokkerImport={handleSokkerImport}
    >
      <Finances
        dashboard={dashboard}
        financialStrategy={financialStrategy}
        onSelectPlayer={handleSelectPlayer}
        squadPlanning={squadPlanning}
        status={status}
      />
    </AppShell>
  );
}
