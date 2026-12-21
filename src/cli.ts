#!/usr/bin/env node
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createCryptoGraphqlServer } from './server.js';

const pkg = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
) as { version: string };

export const HELP_TEXT = `crypto-graphql-api v${pkg.version}

Typed GraphQL Yoga API for Hyperliquid and live market data across 10 exchanges,
powered by the Siebly SDKs. No API keys needed.

Usage:
  crypto-graphql-api [options]

Options:
  --port <n>     Port to listen on (default: PORT env or 4000)
  --host <addr>  Host to bind (default: HOST env or 127.0.0.1)
  --cors         Send permissive CORS headers (any origin)
  -h, --help     Show this help
  -v, --version  Print the version
`;

export interface CliConfig {
  port: number;
  host: string;
  cors: boolean;
  help: boolean;
  version: boolean;
}

function parsePort(raw: string): number {
  const port = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`Invalid port "${raw}". Expected an integer between 0 and 65535.`);
  }
  return port;
}

export function parseCliArgs(
  argv: readonly string[],
  env: Record<string, string | undefined> = process.env,
): CliConfig {
  const config: CliConfig = {
    port: env.PORT ? parsePort(env.PORT) : 4000,
    host: env.HOST ?? '127.0.0.1',
    cors: false,
    help: false,
    version: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      config.help = true;
    } else if (arg === '-v' || arg === '--version') {
      config.version = true;
    } else if (arg === '--cors') {
      config.cors = true;
    } else if (arg === '--port') {
      const next = argv[++i];
      if (!next) throw new Error('Missing value for --port');
      config.port = parsePort(next);
    } else if (arg.startsWith('--port=')) {
      config.port = parsePort(arg.slice('--port='.length));
    } else if (arg === '--host') {
      const next = argv[++i];
      if (!next) throw new Error('Missing value for --host');
      config.host = next;
    } else if (arg.startsWith('--host=')) {
      const host = arg.slice('--host='.length);
      if (!host) throw new Error('Missing value for --host');
      config.host = host;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return config;
}

export async function runCli(argv: readonly string[] = process.argv.slice(2)): Promise<void> {
  let config: CliConfig;
  try {
    config = parseCliArgs(argv);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`Error: ${message}\n`);
    console.error(HELP_TEXT);
    process.exit(2);
  }

  if (config.help) {
    console.log(HELP_TEXT);
    return;
  }

  if (config.version) {
    console.log(pkg.version);
    return;
  }

  const app = createCryptoGraphqlServer({ cors: config.cors });
  const { url, port } = await app.listen(config.port, config.host);
  console.log(`Crypto GraphQL API listening at ${url}`);
  console.log(`Health check at http://${config.host}:${port}/health`);

  const shutdown = async (): Promise<void> => {
    await app.close();
    process.exit(0);
  };

  process.on('SIGINT', () => {
    void shutdown();
  });
  process.on('SIGTERM', () => {
    void shutdown();
  });
}

function isDirectExecution(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isDirectExecution()) {
  runCli().catch((err: unknown) => {
    console.error(err);
    process.exit(1);
  });
}
