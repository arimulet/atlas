"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  fetchYouthPerformances,
  syncSokker,
  type ActiveClubInfo
} from "@/api";
import type { YouthPerformancesResponse } from "@atlas/application";
import { AppShell } from "@/components/AppShell";
import { YouthPerformances } from "@/components/Youth/YouthPerformances";
import type { SokkerImportCredentials } from "@/components/SokkerImporterForm/types";
import { pathForMainView } from "@/app/routing";
import { useAuth, markSessionAsServerValidated } from "@/context/AuthContext";
import { useClub } from "@/context/ClubContext";
import { AuthScreen } from "@/components/Auth/AuthScreen";
import type { ServerSessionUser } from "@/lib/session";

interface YouthPerformancesClientViewProps {
  initialServerUser: ServerSessionUser | null;
  initialClub: ActiveClubInfo | null;
}

export function YouthPerformancesClientView({
  initialServerUser,
  initialClub
}: YouthPerformancesClientViewProps) {
  const { user, loading: authLoading } = useAuth();
  const { club: clientClub, refreshClub, hydrateClub } = useClub();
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
  const clubId = activeClub?.id ?? (activeClub?.clubId ? String(activeClub.clubId) : null);

  const [isSokkerImportOpen, setIsSokkerImportOpen] = useState(false);
  const [performances, setPerformances] = useState<YouthPerformancesResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [hasLoadError, setHasLoadError] = useState(false);

  const isAuthenticated = Boolean(user || initialServerUser);

  const loadData = useCallback(async () => {
    try {
      setIsLoading(true);
      setHasLoadError(false);
      const youth = await fetchYouthPerformances();
      setPerformances(youth);
      return true;
    } catch {
      setPerformances(null);
      setHasLoadError(true);
      return false;
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isAuthenticated && !authLoading) {
      setPerformances(null);
      return;
    }

    if (isAuthenticated && clubId) {
      void loadData();
    }
  }, [isAuthenticated, authLoading, clubId, loadData]);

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
        await Promise.all([loadData(), refreshClub()]);
        setIsSokkerImportOpen(false);
      }

      return body;
    },
    [user, loadData, refreshClub]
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
      activeView="youth-performances"
      diagnosticAlertCount={0}
      isSokkerImportOpen={isSokkerImportOpen}
      navigationKey="/youth/performances"
      onViewChange={handleViewChange}
      onCloseSokkerImport={() => setIsSokkerImportOpen(false)}
      onOpenSokkerImport={() => setIsSokkerImportOpen(true)}
      onSokkerImport={handleSokkerImport}
    >
      {hasLoadError ? <p className="atlas-youth-panel__message is-error">Unable to load performances.</p> : <YouthPerformances
        clubId={clubId}
        data={performances}
        loading={isLoading}
      />}
    </AppShell>
  );
}
