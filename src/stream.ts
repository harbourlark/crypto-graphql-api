import {
  WebsocketClient,
  type DefaultLogger,
  type WebsocketMessageEvent,
} from '@siebly/hyperliquid-api';
import { hyperliquidDexOf, resolveHyperliquidCoins } from './hyperliquid.js';
import type { MidPriceUpdate } from './types.js';

const quietLogger: DefaultLogger = {
  trace: () => undefined,
  info: () => undefined,
  error: () => undefined,
};

/**
 * Stream Hyperliquid mid prices over the allMids WebSocket feeds.
 * Coins are resolved through the SDK nameToCoin(), so kPEPE, KPEPE, PURR/USDC, HYPE/USDC,
 * @107 and HIP-3 coins such as xyz:TSLA all stream. HIP-3 coins are published on their own
 * DEX feed, which is subscribed alongside the default feed when needed.
 * Unknown coins raise ValidationError (BAD_USER_INPUT) before the stream opens.
 */
export async function* streamHyperliquidMids(
  rawCoins: readonly string[] = ['BTC', 'ETH', 'SOL'],
): AsyncGenerator<MidPriceUpdate[], void, unknown> {
  const coins = await resolveHyperliquidCoins(rawCoins, ['BTC', 'ETH', 'SOL']);
  const queue: MidPriceUpdate[][] = [];
  let notify: (() => void) | null = null;
  let closed = false;

  const wake = (): void => {
    const fn = notify;
    notify = null;
    if (fn) fn();
  };

  const client = new WebsocketClient({ connectionTimeout: 10_000 }, quietLogger);

  client.on('message', (event: WebsocketMessageEvent) => {
    if (event.channel !== 'allMids' || closed) return;
    const updatedAt = new Date().toISOString();
    const updates: MidPriceUpdate[] = [];
    for (const coin of coins) {
      const mid = Number(event.data.mids[coin]);
      if (Number.isFinite(mid) && mid > 0) {
        updates.push({ coin, mid, updatedAt });
      }
    }
    if (updates.length > 0) {
      queue.push(updates);
      wake();
    }
  });

  client.on('exception', () => undefined);

  const dexes = new Set<string>();
  if (coins.some((coin) => hyperliquidDexOf(coin) === null)) dexes.add('');
  for (const coin of coins) {
    const dex = hyperliquidDexOf(coin);
    if (dex) dexes.add(dex);
  }
  const subscriptions = [...dexes].map((dex) =>
    dex ? { type: 'allMids' as const, dex } : { type: 'allMids' as const },
  );

  try {
    await client.subscribe(subscriptions.length > 0 ? subscriptions : [{ type: 'allMids' }]);
    while (!closed) {
      if (queue.length === 0) {
        await new Promise<void>((resolve) => {
          notify = resolve;
        });
      }
      while (queue.length > 0) {
        const batch = queue.shift();
        if (batch) yield batch;
      }
    }
  } finally {
    closed = true;
    wake();
    client.closeAll();
  }
}
