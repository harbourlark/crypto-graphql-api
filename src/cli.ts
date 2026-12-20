import { createCryptoGraphqlServer } from './server.js';

const port = Number(process.env.PORT ?? '4000');
const host = process.env.HOST ?? '127.0.0.1';

const app = createCryptoGraphqlServer();
const { url } = await app.listen(port, host);
console.log(`Crypto GraphQL API listening at ${url}`);
console.log(`Health check at http://${host}:${port}/health`);

const shutdown = async () => {
  await app.close();
  process.exit(0);
};

process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
