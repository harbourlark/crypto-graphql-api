import { getHyperliquidClient } from './clients.js';
import { ValidationError } from './validation.js';

const HYPERLIQUID_COIN_RE = /^[A-Za-z0-9@#:/._-]{1,32}$/;

const COIN_HINT =
  'Use a perpetual ticker such as BTC or kPEPE, a spot pair such as PURR/USDC or HYPE/USDC, a spot index such as @107, or a HIP-3 coin such as xyz:TSLA.';

/**
 * Clean a Hyperliquid coin name while keeping the characters coin names use (/, @, : and #).
 * Names written entirely in lower case are upper-cased, so btc -> BTC and kpepe -> KPEPE;
 * mixed-case names such as kPEPE are kept as typed.
 */
export function cleanHyperliquidCoin(raw: string, field = 'coin'): string {
  const cleaned = raw.trim();
  if (!HYPERLIQUID_COIN_RE.test(cleaned) || !/[A-Za-z0-9]/.test(cleaned)) {
    throw new ValidationError(`Invalid ${field} "${raw}". ${COIN_HINT}`);
  }
  return cleaned === cleaned.toLowerCase() ? cleaned.toUpperCase() : cleaned;
}

async function tryNameToCoin(name: string): Promise<string | null> {
  try {
    return await getHyperliquidClient().nameToCoin(name);
  } catch (err) {
    if (err instanceof RangeError) return null;
    throw err;
  }
}

/**
 * Resolve a Hyperliquid coin name through the SDK nameToCoin(), so KPEPE -> kPEPE,
 * HYPE/USDC -> @107 and XYZ:TSLA -> xyz:TSLA. Pair suffixes accepted elsewhere in this API
 * (BTC-PERP, BTC-USDT, BTC/USDC) are stripped when the full name is not a Hyperliquid market.
 * Unknown coins raise ValidationError (BAD_USER_INPUT).
 */
export async function resolveHyperliquidCoin(requested: string, field = 'coin'): Promise<string> {
  const cleaned = cleanHyperliquidCoin(requested, field);
  try {
    const direct = await tryNameToCoin(cleaned);
    if (direct) return direct;
    const candidates: string[] = [];
    const withoutPerp = cleaned.replace(/[-_/]?PERP$/, '');
    if (withoutPerp && withoutPerp !== cleaned) candidates.push(withoutPerp);
    if (!cleaned.includes('/')) {
      const withoutQuote = cleaned.replace(/[-/_]?(USDT|USDC|USD)$/, '');
      if (withoutQuote && withoutQuote !== cleaned) candidates.push(withoutQuote);
    }
    for (const candidate of candidates) {
      const resolved = await tryNameToCoin(candidate);
      if (resolved) return resolved;
    }
  } catch {
    // Metadata could not be loaded; try the request with the cleaned name.
    return cleaned;
  }
  throw new ValidationError(`Unknown Hyperliquid coin "${requested.trim()}". ${COIN_HINT}`);
}

/** Resolve, deduplicate and validate a list of Hyperliquid coins. */
export async function resolveHyperliquidCoins(
  list: readonly string[] | null | undefined,
  fallback: readonly string[],
  maxCoins = 50,
): Promise<string[]> {
  if (list === undefined || list === null) return [...fallback];
  if (list.length === 0) {
    throw new ValidationError('Argument "coins" must contain at least one coin symbol.');
  }
  if (list.length > maxCoins) {
    throw new ValidationError(`Argument "coins" supports at most ${maxCoins} symbols.`);
  }
  const resolved: string[] = [];
  for (const coin of list) {
    const canonical = await resolveHyperliquidCoin(coin, 'coin');
    if (!resolved.includes(canonical)) resolved.push(canonical);
  }
  return resolved;
}

/** True for Hyperliquid spot markets, which are named "@<index>" or "BASE/QUOTE". */
export function isHyperliquidSpotCoin(coin: string): boolean {
  return coin.startsWith('@') || coin.includes('/');
}

/** Human label for a resolved Hyperliquid coin: spot markets keep their name, perps get -PERP. */
export function hyperliquidMarketLabel(coin: string): string {
  return isHyperliquidSpotCoin(coin) || coin.startsWith('#') ? coin : `${coin}-PERP`;
}

/** HIP-3 builder DEX prefix of a coin such as xyz:TSLA, or null for default DEX and spot coins. */
export function hyperliquidDexOf(coin: string): string | null {
  const colon = coin.indexOf(':');
  return colon > 0 ? coin.slice(0, colon) : null;
}
