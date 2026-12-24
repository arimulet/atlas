interface CurrencyRate {
  currencyName: string;
  currencyRate: number;
}

/** Returns null when a rate is unknown, so the simulator estimates the wage instead. */
export function convertWageCurrency(
  wage: number,
  fromCurrency: string,
  toCurrency: string,
  rates: readonly CurrencyRate[]
): number | null {
  if (fromCurrency === toCurrency) return wage;
  const rateOf = (currency: string) =>
    rates.find((rate) => rate.currencyName === currency)?.currencyRate ?? 0;
  const fromRate = rateOf(fromCurrency);
  const toRate = rateOf(toCurrency);
  return fromRate > 0 && toRate > 0 ? Math.round((wage * fromRate) / toRate) : null;
}
