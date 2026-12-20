import {
  WebsocketClient,
  type DefaultLogger,
  type WebsocketMessageEvent,
} from '@siebly/hyperliquid-api';
import { normalizeBase } from './exchanges.js';
import type { MidPriceUpdate } from './types.js';

const quietLogger: DefaultLogger = {
  trace: () => undefined,
  info: () => undefined,
  error: () => undefined,
};

export async function* streamHyperliquidMids(
  rawCoins: readonly string[] = ['BTC', 'ETH', 'SOL'],
): AsyncGenerator<MidPriceUpdate[], void, unknown> {
  const coins = rawCoins.map((c) => normalizeBase(c));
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

  try {
    await client.subscribe({ type: 'allMids' });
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
