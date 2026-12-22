const APPLICATION_TITLE = "Sokker ATLAS";

const pageNameByPath: Record<string, string> = {
  "/": "Dashboard",
  "/diagnostics": "Diagnostics",
  "/finances": "Finances",
  "/insights": "Insights",
  "/investment-simulator": "Investment Simulator",
  "/squad/market-value": "Market Value",
  "/player-decisions": "Player Decisions",
  "/squad": "Squad",
  "/stadium": "Stadium",
  "/youth": "Youth",
  "/youth/performances": "Academy Performances"
};

export function formatBrowserTitle(pageName: string): string {
  return `${APPLICATION_TITLE} - ${pageName}`;
}

export function getPageNameForPath(pathname: string): string {
  if (pathname.startsWith("/player/")) {
    return "Player";
  }

  return pageNameByPath[pathname] ?? "Dashboard";
}
