import { createRelayServer } from './server.js';

async function main(): Promise<void> {
  const token = process.env.DESKTOP_LINK_TOKEN;
  if (!token) throw new Error('DESKTOP_LINK_TOKEN is required (at least 32 characters; no default token)');
  const host = process.env.DESKTOP_LINK_HOST ?? '127.0.0.1';
  const portText = process.env.DESKTOP_LINK_PORT ?? '58900';
  if (!/^\d{1,5}$/.test(portText)) throw new Error('Invalid DESKTOP_LINK_PORT');
  const port = Number(portText);
  if (port < 1 || port > 65535) throw new Error('Invalid DESKTOP_LINK_PORT');
  const server = await createRelayServer({ token, host, port });
  console.info(`Desktop Link Relay listening on ${server.url}; terminate TLS at a reverse proxy for non-loopback clients. No desktop capture runs in this service.`);
  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    void server.close().then(() => { process.exitCode = 0; }, () => { process.exitCode = 1; });
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}
void main().catch(error => {
  console.error(error instanceof Error ? error.message : 'Relay startup failed');
  process.exitCode = 1;
});
