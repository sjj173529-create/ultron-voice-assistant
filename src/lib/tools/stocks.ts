import type { StockAnalysisResult } from "@/lib/types";

const DISCLAIMER = "For informational purposes only — not financial advice.";

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function buildShortStockAnalysis(params: {
  symbol: string;
  name: string;
  price: number;
  previousClose: number;
  fiveDayChangePercent?: number;
  twentyDayChangePercent?: number;
  fiftyTwoWeekHigh?: number;
  fiftyTwoWeekLow?: number;
}): { trendSignal: "bullish" | "bearish" | "neutral"; analysis: string } {
  const dayPct =
    params.previousClose > 0
      ? ((params.price - params.previousClose) / params.previousClose) * 100
      : 0;
  const fiveDay = params.fiveDayChangePercent ?? dayPct;
  const twentyDay = params.twentyDayChangePercent ?? fiveDay;

  let trendSignal: "bullish" | "bearish" | "neutral" = "neutral";
  if (fiveDay >= 1.5 && twentyDay >= 2) {
    trendSignal = "bullish";
  } else if (fiveDay <= -1.5 && twentyDay <= -2) {
    trendSignal = "bearish";
  } else if (dayPct > 1 && fiveDay > 0) {
    trendSignal = "bullish";
  } else if (dayPct < -1 && fiveDay < 0) {
    trendSignal = "bearish";
  }

  const parts: string[] = [];
  parts.push(
    `${params.name} (${params.symbol}) is trading at ${params.price.toFixed(2)}, ${
      dayPct >= 0 ? "up" : "down"
    } ${Math.abs(dayPct).toFixed(2)}% vs previous close.`
  );

  if (params.fiveDayChangePercent !== undefined) {
    parts.push(
      `5-day momentum is ${fiveDay >= 0 ? "+" : ""}${fiveDay.toFixed(2)}%${
        params.twentyDayChangePercent !== undefined
          ? ` and ~1-month change is ${twentyDay >= 0 ? "+" : ""}${twentyDay.toFixed(2)}%`
          : ""
      }.`
    );
  }

  if (
    params.fiftyTwoWeekHigh !== undefined &&
    params.fiftyTwoWeekLow !== undefined &&
    params.fiftyTwoWeekHigh > params.fiftyTwoWeekLow
  ) {
    const position =
      ((params.price - params.fiftyTwoWeekLow) /
        (params.fiftyTwoWeekHigh - params.fiftyTwoWeekLow)) *
      100;
    parts.push(
      `It sits at ${Math.max(0, Math.min(100, Math.round(position)))}% of its 52-week range (${params.fiftyTwoWeekLow.toFixed(2)}–${params.fiftyTwoWeekHigh.toFixed(2)}).`
    );
  }

  return {
    trendSignal,
    analysis: parts.join(" "),
  };
}

async function fetchFromAlphaVantage(
  symbol: string,
  apiKey: string
): Promise<StockAnalysisResult> {
  const url = `https://www.alphavantage.co/query?function=GLOBAL_QUOTE&symbol=${encodeURIComponent(
    symbol
  )}&apikey=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, { cache: "no-store" });
  const data = (await res.json()) as {
    "Global Quote"?: Record<string, string>;
    Note?: string;
    Information?: string;
  };

  const quote = data["Global Quote"];
  if (!res.ok || !quote || !quote["05. price"]) {
    throw new Error(
      data.Note ||
        data.Information ||
        `Alpha Vantage returned no quote for ${symbol}`
    );
  }

  const price = round2(Number(quote["05. price"]));
  const previousClose = round2(Number(quote["08. previous close"] || price));
  const change = round2(Number(quote["09. change"] || price - previousClose));
  const changePercent = round2(
    previousClose > 0 ? (change / previousClose) * 100 : 0
  );
  const { trendSignal, analysis } = buildShortStockAnalysis({
    symbol,
    name: symbol,
    price,
    previousClose,
  });

  return {
    symbol,
    name: symbol,
    currency: "USD",
    price,
    previousClose,
    change,
    changePercent,
    dayHigh: Number(quote["03. high"] || 0) || undefined,
    dayLow: Number(quote["04. low"] || 0) || undefined,
    volume: Number(quote["06. volume"] || 0) || undefined,
    trendSignal,
    analysis,
    disclaimer: DISCLAIMER,
    asOf: quote["07. latest trading day"] || new Date().toISOString(),
    source: "Alpha Vantage",
  };
}

async function fetchFromYahoo(symbol: string): Promise<StockAnalysisResult> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
    symbol
  )}?range=1mo&interval=1d`;
  const res = await fetch(url, {
    headers: {
      "User-Agent": "Mozilla/5.0 (compatible; UltronAssistant/1.0)",
    },
    cache: "no-store",
  });

  const data = (await res.json()) as {
    chart?: {
      result?: Array<{
        meta?: {
          symbol?: string;
          shortName?: string;
          longName?: string;
          currency?: string;
          regularMarketPrice?: number;
          chartPreviousClose?: number;
          previousClose?: number;
          regularMarketDayHigh?: number;
          regularMarketDayLow?: number;
          regularMarketVolume?: number;
          fiftyTwoWeekHigh?: number;
          fiftyTwoWeekLow?: number;
          regularMarketTime?: number;
        };
        indicators?: {
          quote?: Array<{
            close?: Array<number | null>;
          }>;
        };
      }>;
      error?: { description?: string };
    };
  };

  if (!res.ok || data.chart?.error) {
    throw new Error(
      data.chart?.error?.description ||
        `Yahoo Finance lookup failed for ${symbol} (HTTP ${res.status})`
    );
  }

  const result = data.chart?.result?.[0];
  const meta = result?.meta;
  if (!meta || typeof meta.regularMarketPrice !== "number") {
    throw new Error(`No market quote found for ticker "${symbol}".`);
  }

  const closes = (result.indicators?.quote?.[0]?.close || []).filter(
    (c): c is number => typeof c === "number" && Number.isFinite(c)
  );
  const price = round2(meta.regularMarketPrice);
  const previousClose = round2(
    meta.previousClose ??
      meta.chartPreviousClose ??
      closes[closes.length - 2] ??
      price
  );
  const change = round2(price - previousClose);
  const changePercent = round2(
    previousClose > 0 ? (change / previousClose) * 100 : 0
  );

  const fiveDaysAgo =
    closes.length >= 6 ? closes[closes.length - 6] : closes[0];
  const twentyDaysAgo = closes.length >= 2 ? closes[0] : undefined;

  const fiveDayChangePercent =
    fiveDaysAgo && fiveDaysAgo > 0
      ? round2(((price - fiveDaysAgo) / fiveDaysAgo) * 100)
      : undefined;
  const twentyDayChangePercent =
    twentyDaysAgo && twentyDaysAgo > 0
      ? round2(((price - twentyDaysAgo) / twentyDaysAgo) * 100)
      : undefined;

  const name = meta.shortName || meta.longName || symbol;
  const { trendSignal, analysis } = buildShortStockAnalysis({
    symbol: meta.symbol || symbol,
    name,
    price,
    previousClose,
    fiveDayChangePercent,
    twentyDayChangePercent,
    fiftyTwoWeekHigh: meta.fiftyTwoWeekHigh,
    fiftyTwoWeekLow: meta.fiftyTwoWeekLow,
  });

  return {
    symbol: meta.symbol || symbol,
    name,
    currency: meta.currency || "USD",
    price,
    previousClose,
    change,
    changePercent,
    dayHigh: meta.regularMarketDayHigh
      ? round2(meta.regularMarketDayHigh)
      : undefined,
    dayLow: meta.regularMarketDayLow
      ? round2(meta.regularMarketDayLow)
      : undefined,
    volume: meta.regularMarketVolume,
    fiftyTwoWeekHigh: meta.fiftyTwoWeekHigh
      ? round2(meta.fiftyTwoWeekHigh)
      : undefined,
    fiftyTwoWeekLow: meta.fiftyTwoWeekLow
      ? round2(meta.fiftyTwoWeekLow)
      : undefined,
    fiveDayChangePercent,
    twentyDayChangePercent,
    trendSignal,
    analysis,
    disclaimer: DISCLAIMER,
    asOf: meta.regularMarketTime
      ? new Date(meta.regularMarketTime * 1000).toISOString()
      : new Date().toISOString(),
    source: "Yahoo Finance",
  };
}

export async function getStockQuoteAndAnalysis(
  rawSymbol: string
): Promise<StockAnalysisResult> {
  const symbol = rawSymbol
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9.\-^]/g, "");
  if (!symbol) {
    throw new Error("A valid stock ticker symbol (e.g. NVDA, AAPL) is required.");
  }

  if (process.env.ALPHA_VANTAGE_KEY) {
    try {
      return await fetchFromAlphaVantage(symbol, process.env.ALPHA_VANTAGE_KEY);
    } catch {
      // Fallback to Yahoo Finance if Alpha Vantage hits rate limits
    }
  }

  return fetchFromYahoo(symbol);
}
