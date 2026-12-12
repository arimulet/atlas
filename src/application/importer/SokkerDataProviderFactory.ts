import { SokkerJsonApiProvider } from "./providers/api/SokkerJsonApiProvider.js";
import type { SokkerDataProvider } from "./providers/SokkerDataProvider.js";
import type { SokkerCredentials } from "./types.js";

export function createSokkerDataProvider(credentials: SokkerCredentials): SokkerDataProvider {
  return new SokkerJsonApiProvider(credentials);
}

let lookupProvider: {
  login: string;
  password: string;
  provider: SokkerDataProvider;
} | null = null;

/** Reuses only the lookup account session within this server process. */
export function getSokkerLookupProvider(credentials: SokkerCredentials): SokkerDataProvider {
  if (
    !lookupProvider ||
    lookupProvider.login !== credentials.login ||
    lookupProvider.password !== credentials.password
  ) {
    lookupProvider = {
      ...credentials,
      provider: new SokkerJsonApiProvider(credentials, (phase, durationMs) => {
        console.info("[Sokker lookup timing]", { phase, durationMs: Math.round(durationMs) });
      })
    };
  }
  return lookupProvider.provider;
}
