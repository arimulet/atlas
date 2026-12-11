"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  fetchClubDiagnostic,
  fetchPlayersWatch,
  fetchActionQueue,
  syncSokker,
  type FinancialStrategyData,
  type ActiveClubInfo
} from "@/api";
import type {
  ClubDashboard,
  DashboardStatus,
  ImportResponse,
  RealYouthAcademyPlanning,
  SquadPlanningBundle
} from "@/app/types";
import { AppShell } from "@/components/AppShell";
import { Dashboard } from "@/components/Dashboard";
import type { SokkerImportCredentials } from "@/components/SokkerImporterForm/types";
import { pathForMainView, pathForPlayerDetail } from "@/app/routing";
import { useAuth, markSessionAsServerValidated } from "@/context/AuthContext";
import { useClub } from "@/context/ClubContext";
import { AuthScreen } from "@/components/Auth/AuthScreen";
import { createFinancialStrategyViewModel } from "@/app/features/financialStrategy/financial-strategy-view-model";
import type { ServerSessionUser } from "@/lib/session";

interface InsightsClientViewProps {
  initialServerUser: ServerSessionUser | null;
  initialClub: ActiveClubInfo | null;
}

export function InsightsClientView({ initialServerUser, initialClub }: InsightsClientViewProps) {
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
  const [dashboardStatus, setDashboardStatus] = useState<DashboardStatus>("idle");
  const [dashboard, setDashboard] = useState<ClubDashboard | null>(null);
  const [youthStatus, setYouthStatus] = useState<DashboardStatus>("idle");
  const [youthAcademy, setYouthAcademy] = useState<RealYouthAcademyPlanning | null>(null);
  const [squadPlanningStatus, setSquadPlanningStatus] = useState<DashboardStatus>("idle");
  const [squadPlanning, setSquadPlanning] = useState<SquadPlanningBundle | null>(null);
  const [financialData, setFinancialData] = useState<FinancialStrategyData | null>(null);
  const [financialStatus, setFinancialStatus] = useState<DashboardStatus>("idle");
  const [diagnostic, setDiagnostic] = useState<ImportResponse["diagnostic"]>(null);
  const loadVersion = useRef(0);

  const isAuthenticated = Boolean(user || initialServerUser);

  const loadDashboardData = useCallback(async () => {
    const version = ++loadVersion.current;
    setDashboardStatus("loading");
    setYouthStatus("loading");
    setSquadPlanningStatus("loading");
    setFinancialStatus("loading");
    const tasks = [
      fetchPlayersWatch()
        .then((data) => {
          if (version === loadVersion.current) {
            setDashboard(data.dashboard);
            setDashboardStatus(data.dashboard ? "ready" : "error");
            setYouthAcademy(data.youth);
            setYouthStatus(data.youth ? "ready" : "error");
          }
          return Boolean(data.dashboard && data.youth);
        })
        .catch(() => {
          if (version === loadVersion.current) {
            setDashboard(null);
            setDashboardStatus("error");
            setYouthAcademy(null);
            setYouthStatus("error");
          }
          throw new Error("Dashboard unavailable");
        }),
      fetchActionQueue()
        .then((data) => {
          if (version === loadVersion.current) {
            setSquadPlanning(data.squad);
            setSquadPlanningStatus(data.squad ? "ready" : "error");
            setFinancialData(data.financial);
            setFinancialStatus(data.financial ? "ready" : "error");
          }
          return Boolean(data.squad && data.financial);
        })
        .catch(() => {
          if (version === loadVersion.current) {
            setSquadPlanning(null);
            setSquadPlanningStatus("error");
            setFinancialData(null);
            setFinancialStatus("error");
          }
          throw new Error("Squad planning unavailable");
        }),
      fetchClubDiagnostic()
        .then((data) => {
          if (version === loadVersion.current) setDiagnostic(data);
          return true;
        })
        .catch(() => {
          if (version === loadVersion.current) setDiagnostic(null);
          throw new Error("Diagnostics unavailable");
        })
    ];
    const results = await Promise.allSettled(tasks);
    return results.every((result) => result.status === "fulfilled" && result.value);
  }, []);

  useEffect(() => {
    if (!isAuthenticated && !authLoading) {
      setDashboard(null);
      setDashboardStatus("idle");
      setYouthAcademy(null);
      setYouthStatus("idle");
      setSquadPlanning(null);
      setSquadPlanningStatus("idle");
      setFinancialData(null);
      setFinancialStatus("idle");
      setDiagnostic(null);
      return;
    }

    if (isAuthenticated) {
      void loadDashboardData();
    }
    return () => {
      loadVersion.current += 1;
    };
  }, [isAuthenticated, authLoading, loadDashboardData]);

  const financialStrategy = {
    status: financialStatus,
    viewModel: financialData
      ? createFinancialStrategyViewModel(
          financialData,
          dashboard?.club?.currency ?? activeClub?.currency ?? null,
          squadPlanning
        )
      : null
  };

  const diagnosticAlertCount = useMemo(
    () =>
      diagnostic?.findings?.filter(
        (finding) => finding.severity === "high" || finding.severity === "medium"
      ).length ?? 0,
    [diagnostic]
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
        const loaded = await loadDashboardData();
        if (!loaded) {
          throw new Error("Data updated, but unable to reload Insights.");
        }
        setIsSokkerImportOpen(false);
      }

      return body;
    },
    [user, loadDashboardData]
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
      activeView="insights"
      diagnosticAlertCount={diagnosticAlertCount}
      isSokkerImportOpen={isSokkerImportOpen}
      navigationKey="/insights"
      onViewChange={handleViewChange}
      onCloseSokkerImport={() => setIsSokkerImportOpen(false)}
      onOpenSokkerImport={() => setIsSokkerImportOpen(true)}
      onSokkerImport={handleSokkerImport}
    >
      <Dashboard
        dashboard={dashboard}
        dashboardStatus={dashboardStatus}
        onNavigateToView={handleViewChange}
        onSelectPlayer={handleSelectPlayer}
        youthAcademy={youthAcademy}
        youthStatus={youthStatus}
        squadPlanning={squadPlanning}
        squadPlanningStatus={squadPlanningStatus}
        financialStrategy={financialStrategy}
      />
    </AppShell>
  );
}
