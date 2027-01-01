import type {
  FrontendOpenOrder,
  PerpMeta,
  RestClient,
  SpotMetaAndAssetContexts,
} from '@siebly/hyperliquid-api';
import { getHyperliquidClient } from './clients.js';
import { formatExchangeError } from './errors.js';
import { validateEvmAddress, ValidationError } from './validation.js';

export type PortfolioClient = Pick<
  RestClient,
  | 'getPerpDexs'
  | 'getPerpAccountSummary'
  | 'getPerpAssetContexts'
  | 'getAllPerpMetadata'
  | 'getSpotBalances'
  | 'getSpotAssetContexts'
  | 'getUserAbstraction'
  | 'getFrontendOpenOrders'
>;

export interface PortfolioInput {
  address: string;
  hip3Dexs?: string[] | null;
  includeOpenOrders?: boolean | null;
}

export interface PortfolioError {
  section: string;
  message: string;
}

function num(value: string | number, field: string): number {
  const n =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value)
        : NaN;
  if (!Number.isFinite(n)) throw new Error('Hyperliquid returned an invalid ' + field);
  return n;
}

function optionalNum(value: string | number | null | undefined, field: string): number | null {
  return value === null || value === undefined ? null : num(value, field);
}

function positive(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || (typeof value === 'string' && value.trim() === '')) {
    return null;
  }
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

export interface SpotPrice {
  price: number;
  source: 'USDC' | 'DIRECT' | 'ROUTED';
}

/** Value each token in USDC, preferring direct USDC markets and then shorter routes. */
export function buildSpotPrices([meta, contexts]: SpotMetaAndAssetContexts): Map<number, SpotPrice> {
  const byCoin = new Map(contexts.map((context) => [context.coin, context]));
  const prices = new Map<number, SpotPrice>();
  const usdc = meta.tokens.find((token) => token.name === 'USDC' && token.index === 0);
  if (!usdc) return prices;
  prices.set(usdc.index, { price: 1, source: 'USDC' });

  const edges = new Map<number, { token: number; price: number }[]>();
  const add = (from: number, to: number, price: number) => {
    if (!Number.isFinite(price) || price <= 0) return;
    const list = edges.get(from) ?? [];
    list.push({ token: to, price });
    edges.set(from, list);
  };
  for (const pair of meta.universe) {
    const context = byCoin.get(pair.name);
    if (!context) continue;
    const price = positive(context.midPx) ?? positive(context.markPx);
    if (price === null) continue;
    const [base, quote] = pair.tokens;
    add(quote, base, price);
  }
  // Breadth-first traversal prefers the shortest route from USDC.
  let frontier = [usdc.index];
  for (let depth = 0; frontier.length > 0 && depth < 4; depth++) {
    const next: number[] = [];
    for (const from of frontier) {
      const start = prices.get(from);
      if (!start) continue;
      for (const edge of edges.get(from) ?? []) {
        if (prices.has(edge.token)) continue;
        const price = start.price * edge.price;
        if (!Number.isFinite(price) || price <= 0) continue;
        prices.set(edge.token, { price, source: from === usdc.index ? 'DIRECT' : 'ROUTED' });
        next.push(edge.token);
      }
    }
    frontier = next;
  }
  return prices;
}

function mapOrder(order: FrontendOpenOrder, parentOrderId: string | null = null): PortfolioOrder {
  const price = optionalNum(order.limitPx, 'order price');
  const size = num(order.sz, 'order size');
  return {
    orderId: String(order.oid),
    parentOrderId,
    clientOrderId: order.cloid ?? null,
    coin: order.coin,
    side: order.side === 'B' ? 'BUY' : 'SELL',
    orderType: order.orderType,
    limitPrice: price,
    remainingSize: size,
    originalSize: num(order.origSz, 'original order size'),
    reduceOnly: order.reduceOnly,
    isTrigger: order.isTrigger,
    isPositionTpsl: order.isPositionTpsl,
    triggerPrice: order.isTrigger ? optionalNum(order.triggerPx, 'trigger price') : null,
    triggerCondition: order.isTrigger ? order.triggerCondition || null : null,
    timeInForce: order.tif ?? null,
    createdAt: new Date(num(order.timestamp, 'order timestamp')).toISOString(),
  };
}

export interface PortfolioOrder {
  orderId: string;
  parentOrderId: string | null;
  clientOrderId: string | null;
  coin: string;
  side: string;
  orderType: string;
  limitPrice: number | null;
  remainingSize: number;
  originalSize: number;
  reduceOnly: boolean;
  isTrigger: boolean;
  isPositionTpsl: boolean;
  triggerPrice: number | null;
  triggerCondition: string | null;
  timeInForce: string | null;
  createdAt: string;
}

function flattenOrders(orders: readonly FrontendOpenOrder[]): PortfolioOrder[] {
  const result = new Map<string, PortfolioOrder>();
  const visit = (order: FrontendOpenOrder, parent: string | null) => {
    const id = String(order.oid);
    if (result.has(id)) return;
    result.set(id, mapOrder(order, parent));
    for (const child of order.children ?? []) visit(child, id);
  };
  for (const order of orders) visit(order, null);
  return [...result.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

const MAX_HIP3_DEXS = 20;

/** Read Spot, default perpetual and HIP-3 accounts for one public address. */
export async function fetchHyperliquidPortfolio(
  input: PortfolioInput,
  client?: PortfolioClient,
) {
  const address = validateEvmAddress(input.address);
  const requested = input.hip3Dexs ?? null;
  if (requested !== null) {
    if (requested.length > MAX_HIP3_DEXS) {
      throw new ValidationError('Argument "hip3Dexs" supports at most ' + MAX_HIP3_DEXS + ' DEXs.');
    }
    for (const dex of requested) {
      if (!/^[A-Za-z0-9_-]{1,32}$/.test(dex)) {
        throw new ValidationError('Invalid HIP-3 DEX "' + dex + '". Use a name such as xyz.');
      }
    }
  }
  const api = client ?? getHyperliquidClient();
  const errors: PortfolioError[] = [];
  const warnings: string[] = [];

  async function attempt<T>(section: string, load: () => Promise<T>): Promise<T | null> {
    try {
      const value = await load();
      if (value === null || value === undefined) throw new Error('Hyperliquid returned no data');
      return value;
    } catch (error) {
      errors.push({ section, message: formatExchangeError(error) });
      return null;
    }
  }

  const dexIndexes = new Map<string | null, number>([[null, 0]]);
  let allMetadata: Promise<PerpMeta[] | null> | undefined;
  const loadMetadata = () => {
    allMetadata ??= attempt('perpetualMetadata', async () => {
      const metadata = await api.getAllPerpMetadata();
      if (!Array.isArray(metadata)) throw new Error('Hyperliquid returned invalid perpetual metadata');
      return metadata;
    });
    return allMetadata;
  };

  const discover =
    requested === null || requested.length > 0
      ? await attempt('dexs', async () => {
          const list = await api.getPerpDexs();
          if (!Array.isArray(list)) throw new Error('Hyperliquid returned an invalid DEX list');
          return list.flatMap((dex, index) => {
            if (!dex || !dex.name) return [];
            dexIndexes.set(dex.name, index);
            return [dex.name];
          });
        })
      : [];

  let hip3: string[] = [];
  if (requested !== null && discover !== null) {
    for (const raw of requested) {
      const found = discover.find((dex) => dex.toLowerCase() === raw.toLowerCase());
      if (!found) throw new ValidationError('Unknown Hyperliquid HIP-3 DEX "' + raw + '".');
      if (!hip3.includes(found)) hip3.push(found);
    }
  } else if (discover !== null) {
    hip3 = [...new Set(discover)];
    if (hip3.length > MAX_HIP3_DEXS) {
      throw new ValidationError(
        'Hyperliquid has more than ' + MAX_HIP3_DEXS + ' HIP-3 DEXs. Select at most ' +
          MAX_HIP3_DEXS + ' with "hip3Dexs".',
      );
    }
  }

  const [accountMode, spotResponse, spotMarket] = await Promise.all([
    attempt('accountMode', () => api.getUserAbstraction({ user: address })),
    attempt('spot', () => api.getSpotBalances({ user: address })),
    attempt('spotPrices', async () => {
      const data = await api.getSpotAssetContexts();
      if (!Array.isArray(data) || !data[0] || !Array.isArray(data[1])) {
        throw new Error('Hyperliquid returned invalid Spot market data');
      }
      return { meta: data[0], prices: buildSpotPrices(data) };
    }),
  ]);

  const tokens = new Map(spotMarket?.meta.tokens.map((token) => [token.index, token]) ?? []);
  const spot = spotResponse === null
    ? null
    : await attempt('spot', async () => {
        const maintenance = new Map(spotResponse.tokenToAvailableAfterMaintenance ?? []);
        const balances = spotResponse.balances.map((balance) => {
          const total = num(balance.total, balance.coin + ' balance');
          const held = num(balance.hold, balance.coin + ' held balance');
          const token = tokens.get(balance.token);
          const price = token && token.name === balance.coin
            ? spotMarket?.prices.get(balance.token) ?? null
            : null;
          return {
            token: balance.token,
            coin: balance.coin,
            total,
            held,
            available: total - held,
            availableAfterMaintenance: optionalNum(
              maintenance.get(balance.token),
              balance.coin + ' available after maintenance',
            ),
            entryNotional: num(balance.entryNtl, balance.coin + ' entry notional'),
            priceUsdc: price?.price ?? null,
            valueUsdc: price ? total * price.price : null,
            priceSource: price?.source ?? null,
          };
        });
        balances.sort((a, b) => {
            if (a.valueUsdc === null) return b.valueUsdc === null ? a.token - b.token : 1;
            if (b.valueUsdc === null) return -1;
            return b.valueUsdc - a.valueUsdc;
          });
        return {
          balances,
          pricedValueUsdc: sum(balances.map((balance) => balance.valueUsdc ?? 0)),
          unpricedTokens: balances
            .filter((balance) => balance.valueUsdc === null && balance.total !== 0)
            .map((balance) => balance.coin),
        };
      });

  async function readDex(dex: string | null) {
    const label = dex === null ? 'default' : dex;
    const params = dex === null ? { user: address } : { user: address, dex };
    const metaParams = dex === null ? {} : { dex };
    const ordersPromise = input.includeOpenOrders
      ? attempt('openOrders:' + label, async () => {
          const orders = await api.getFrontendOpenOrders(params);
          return flattenOrders(orders);
        })
      : Promise.resolve(null);
    const accountPromise = attempt('perpetual:' + label, async () => {
      const account = await api.getPerpAccountSummary(params);
      const active = account.assetPositions.filter(({ position }) => num(position.szi, 'position size') !== 0);
      let collateralToken: number | null = null;
      const marks = new Map<string, number>();
      if (active.length > 0) {
        const market = await attempt('perpetualPrices:' + label, () => api.getPerpAssetContexts(metaParams));
        if (market) {
          collateralToken = market[0].collateralToken;
          market[0].universe.forEach((asset, i) => {
            const mark = positive(market[1][i]?.markPx);
            if (mark !== null) marks.set(asset.name, mark);
          });
        }
      } else {
        const index = dexIndexes.get(dex);
        const metadata = await loadMetadata();
        const meta = index === undefined ? undefined : metadata?.[index];
        if (meta) collateralToken = meta.collateralToken;
        else if (metadata) errors.push({ section: 'perpetualMetadata:' + label, message: 'Hyperliquid returned no metadata for this DEX' });
      }
      const collateralPrice = collateralToken === null
        ? null
        : spotMarket?.prices.get(collateralToken)?.price ?? null;
      const positions = active.map(({ position }) => {
        const size = num(position.szi, 'position size');
        const markPrice = marks.get(position.coin) ?? null;
        const liquidationPrice = optionalNum(position.liquidationPx, 'liquidation price');
        return {
          coin: position.coin,
          side: size > 0 ? 'LONG' : 'SHORT',
          size,
          entryPrice: optionalNum(position.entryPx, 'entry price'),
          markPrice,
          liquidationPrice,
          distanceToLiquidationPercent:
            liquidationPrice !== null && liquidationPrice > 0 && markPrice !== null
              ? (Math.abs(markPrice - liquidationPrice) / markPrice) * 100
              : null,
          positionValue: num(position.positionValue, 'position value'),
          unrealizedPnl: num(position.unrealizedPnl, 'unrealised PnL'),
          marginUsed: num(position.marginUsed, 'position margin'),
          leverage: num(position.leverage.value, 'position leverage'),
          leverageType: position.leverage.type,
          fundingSinceOpen: num(position.cumFunding.sinceOpen, 'position funding'),
          returnOnEquityPercent: num(position.returnOnEquity, 'return on equity') * 100,
        };
      });
      const longExposure = sum(positions.filter((p) => p.size > 0).map((p) => Math.abs(p.positionValue)));
      const shortExposure = sum(positions.filter((p) => p.size < 0).map((p) => Math.abs(p.positionValue)));
      const accountValue = num(account.marginSummary.accountValue, 'account value');
      const marginUsed = num(account.marginSummary.totalMarginUsed, 'margin used');
      return {
        collateralToken,
        collateral: collateralToken === null ? null : tokens.get(collateralToken)?.name ?? null,
        accountValue,
        accountValueUsdc: collateralPrice === null ? null : accountValue * collateralPrice,
        marginUsed,
        crossMaintenanceMarginUsed: num(account.crossMaintenanceMarginUsed, 'maintenance margin'),
        withdrawable: num(account.withdrawable, 'withdrawable balance'),
        marginUsagePercent: accountValue > 0 ? (marginUsed / accountValue) * 100 : null,
        longExposure,
        shortExposure,
        grossExposure: longExposure + shortExposure,
        netExposure: longExposure - shortExposure,
        unrealizedPnl: sum(positions.map((p) => p.unrealizedPnl)),
        updatedAt: new Date(num(account.time, 'account timestamp')).toISOString(),
        positions,
      };
    });
    const [account, openOrders] = await Promise.all([accountPromise, ordersPromise]);
    return { dex, account, openOrders };
  }

  const selected: (string | null)[] = [null, ...hip3];
  const perpetuals: Awaited<ReturnType<typeof readDex>>[] = new Array(selected.length);
  let cursor = 0;
  async function worker() {
    while (cursor < selected.length) {
      const index = cursor++;
      perpetuals[index] = await readDex(selected[index]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, selected.length) }, () => worker()));

  const sharedCollateral = accountMode === 'unifiedAccount' || accountMode === 'portfolioMargin';
  if (sharedCollateral) {
    warnings.push('Spot balances provide shared collateral for this account mode. Do not add Spot and perpetual values together.');
  } else if (accountMode === 'dexAbstraction') {
    warnings.push('This account uses DEX abstraction. Spot and perpetual values are reported separately.');
  }

  const complete = errors.length === 0;
  let estimatedTotalValueUsdc: number | null = null;
  const separate =
    (accountMode === 'default' || accountMode === 'disabled') &&
    complete &&
    requested === null &&
    spot !== null &&
    spot.unpricedTokens.length === 0 &&
    perpetuals.every((dex) => dex.account !== null && dex.account.accountValueUsdc !== null);
  if (separate && spot !== null) {
    estimatedTotalValueUsdc =
      spot.pricedValueUsdc + sum(perpetuals.map((dex) => dex.account?.accountValueUsdc ?? 0));
  }
  if (spot && spot.unpricedTokens.length > 0) {
    warnings.push('No USDC price route was found for Spot tokens: ' + spot.unpricedTokens.join(', ') + '.');
  }

  return {
    address,
    accountMode,
    sharedCollateral: accountMode === null ? null : sharedCollateral,
    complete,
    spot,
    perpetuals,
    estimatedTotalValueUsdc,
    errors,
    warnings,
    fetchedAt: new Date().toISOString(),
  };
}

export type HyperliquidPortfolio = Awaited<ReturnType<typeof fetchHyperliquidPortfolio>>;
