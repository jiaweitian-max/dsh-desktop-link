import { afterEach, describe, expect, it } from 'vitest';
import { createServer, request as httpRequest, type IncomingHttpHeaders, type OutgoingHttpHeaders } from 'node:http';
import { connect as connectTCP } from 'node:net';
import { randomBytes, randomUUID } from 'node:crypto';
import { WebSocket } from 'ws';
import { createRelayServer } from '../src/server/server.js';
import { RelayClient, type RelayClientOptions } from '../src/core/relay-client.js';
import { generateKeyPair } from '../src/vendor/remote-crypto/index.js';
import type { DeviceIdentity } from '../src/core/identity.js';
import type { ControlMessage, DeviceDescriptor } from '../src/core/protocol.js';

const closers: (() => Promise<unknown>)[] = [];
afterEach(async () => { for (const close of closers.splice(0).reverse()) await close(); });
function identity(id = randomUUID()): DeviceIdentity { return { id, name: id, ...generateKeyPair() }; }
function descriptor(device: DeviceIdentity): DeviceDescriptor { return { id: device.id, name: device.name, publicKey: device.publicKey }; }
async function endpoint(bootstrap = true) {
  const device = identity(), token = randomBytes(24).toString('hex');
  const relay = await createRelayServer({ host: '127.0.0.1', port: 0, token, ...(bootstrap ? { bootstrap: descriptor(device) } : {}) });
  closers.push(relay.close);
  return { ...relay, device, token, httpURL: relay.url.replace('ws:', 'http:').replace('/desktop-link/v1', '/desktop-link/bootstrap') };
}
interface HTTPResult { status: number; headers: IncomingHttpHeaders; body: string }
function http(url: string, options: { method?: string; headers?: OutgoingHttpHeaders; body?: string } = {}): Promise<HTTPResult> {
  return new Promise((resolve, reject) => {
    const request = httpRequest(url, { method: options.method ?? 'POST', headers: options.headers, agent: false, timeout: 2000 }, response => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', chunk => { body += chunk; });
      response.on('end', () => resolve({ status: response.statusCode!, headers: response.headers, body }));
      response.on('error', reject);
    });
    request.on('error', reject);
    request.on('timeout', () => request.destroy(new Error('Test HTTP request timed out')));
    request.end(options.body);
  });
}
function rawHTTP(url: string, headers: string[]): Promise<string> {
  const target = new URL(url);
  return new Promise((resolve, reject) => {
    const socket = connectTCP({ host: '127.0.0.1', port: Number(target.port) });
    closers.push(async () => { socket.destroy(); });
    let response = '';
    socket.setTimeout(2000, () => socket.destroy(new Error('Test raw HTTP request timed out')));
    socket.on('error', reject); socket.setEncoding('utf8');
    socket.on('data', chunk => { response += chunk; }); socket.on('end', () => resolve(response));
    socket.once('connect', () => socket.write(`POST ${target.pathname} HTTP/1.1\r\n${headers.join('\r\n')}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`));
  });
}
function client(options: Pick<RelayClientOptions, 'url' | 'token'> & Partial<Pick<RelayClientOptions, 'localHostHeader'>>, device = identity(), pins: DeviceDescriptor[] = []) {
  const messages: ControlMessage[] = [], channels: string[] = [], errors: Error[] = [], disconnects: (string | undefined)[] = [];
  const link = new RelayClient({ ...options, identity: device, trustedPeers: () => pins, onDevices: () => {},
    onPeer: (_peer, channel) => channels.push(channel), onMessage: (_peer, message) => messages.push(message),
    onDisconnect: peer => disconnects.push(peer), onError: error => errors.push(error) });
  closers.push(() => link.close());
  return { link, messages, channels, errors, disconnects };
}
function rejectedWS(url: string, headers: OutgoingHttpHeaders): Promise<number> {
  const socket = new WebSocket(url, { headers, handshakeTimeout: 2000 });
  closers.push(() => new Promise<void>(resolve => {
    if (socket.readyState === WebSocket.CLOSED) return resolve();
    socket.once('close', () => resolve()); socket.terminate();
  }));
  return new Promise((resolve, reject) => {
    socket.on('error', () => {});
    socket.once('unexpected-response', (_request, response) => { response.resume(); socket.terminate(); resolve(response.statusCode!); });
    socket.once('open', () => { socket.terminate(); reject(new Error('Unexpected accepted WebSocket')); });
  });
}
// A real HTTP/TCP loopback forwarding fixture models Remote's allowed preview
// adapter: opaque dsh Host routes locally, then upstream Host is rewritten to 127.
// It neither starts a public server nor reads any Remote credentials.
async function preview(targetURL: string) {
  const target = new URL(targetURL), seen: { host?: string; origin?: string; url?: string; authorization?: string }[] = [];
  const sockets = new Set<import('node:net').Socket>();
  let localHostHeader = '';
  const proxy = createServer((request, response) => {
    seen.push({ host: request.headers.host, origin: request.headers.origin, url: request.url, authorization: request.headers.authorization });
    if (request.headers.host !== localHostHeader) { response.writeHead(403, { Connection: 'close' }); response.end(); return; }
    const upstream = httpRequest({ host: '127.0.0.1', port: target.port, path: request.url, method: request.method, agent: false,
      headers: { ...request.headers, host: target.host } }, reply => { response.writeHead(reply.statusCode!, reply.headers); reply.pipe(response); });
    upstream.on('error', () => { response.destroy(); });
    request.on('aborted', () => upstream.destroy());
    request.pipe(upstream);
  });
  proxy.on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
  proxy.on('upgrade', (request, socket, head) => {
    seen.push({ host: request.headers.host, origin: request.headers.origin, url: request.url, authorization: request.headers.authorization });
    if (request.headers.host !== localHostHeader) { socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n'); return; }
    const upstream = connectTCP({ host: '127.0.0.1', port: Number(target.port) });
    sockets.add(upstream); upstream.on('close', () => sockets.delete(upstream));
    upstream.on('error', () => socket.destroy()); socket.on('error', () => upstream.destroy());
    socket.on('close', () => upstream.destroy()); upstream.on('close', () => socket.destroy());
    upstream.once('connect', () => {
      let headers = `GET ${request.url} HTTP/1.1\r\n`;
      for (let index = 0; index < request.rawHeaders.length; index += 2) {
        const name = request.rawHeaders[index]!;
        headers += `${name}: ${name.toLowerCase() === 'host' ? target.host : request.rawHeaders[index + 1]}\r\n`;
      }
      upstream.write(`${headers}\r\n`); if (head.length) upstream.write(head);
      socket.pipe(upstream); upstream.pipe(socket);
    });
  });
  await new Promise<void>((resolve, reject) => { proxy.once('error', reject); proxy.listen(0, '127.0.0.1', () => { proxy.off('error', reject); resolve(); }); });
  const address = proxy.address();
  if (!address || typeof address === 'string') throw new Error('Test preview address unavailable');
  localHostHeader = `dsh-${randomBytes(24).toString('hex')}.localhost:${address.port}`;
  closers.push(async () => { for (const socket of sockets) socket.destroy(); await new Promise<void>((resolve, reject) => proxy.close(error => error ? reject(error) : resolve())); });
  return { localHostHeader, seen, url: `ws://127.0.0.1:${address.port}/desktop-link/v1`, httpURL: `http://127.0.0.1:${address.port}/desktop-link/bootstrap` };
}

describe('opt-in local Desktop endpoint over existing Remote preview (no native operations)', () => {
  it('keeps ordinary Relay health-only and validates bootstrap descriptor/literal bind before listening', async () => {
    const normal = await endpoint(false);
    const denied = await http(normal.httpURL);
    expect(denied.status).toBe(404); expect(denied.body).not.toContain(normal.token);
    const health = await http(normal.httpURL.replace('/desktop-link/bootstrap', '/health'), { method: 'GET' });
    expect(health.status).toBe(200); expect(JSON.parse(health.body)).toEqual({ ok: true });
    for (const host of ['0.0.0.0', 'localhost', '::1', '127.0.0.2']) {
      await expect(createRelayServer({ host, token: normal.token, bootstrap: descriptor(normal.device) })).rejects.toThrow(/literal 127/);
    }
    await expect(createRelayServer({ token: normal.token, bootstrap: normal.device })).rejects.toThrow(); // Do not publish privateKey.
  });
  it('returns only the validated local descriptor and in-memory secret on bodyless POST using actual ephemeral port', async () => {
    const local = await endpoint();
    expect(new URL(local.url).hostname).toBe('127.0.0.1'); expect(Number(new URL(local.url).port)).toBeGreaterThan(0);
    const result = await http(local.httpURL);
    expect(result.status).toBe(200); expect(JSON.parse(result.body)).toEqual({ version: 1, device: descriptor(local.device), token: local.token });
    expect(result.body).not.toContain(local.device.privateKey);
    expect(result.headers['cache-control']).toBe('no-store'); expect(result.headers['content-type']).toBe('application/json');
    expect(result.headers['access-control-allow-origin']).toBeUndefined(); expect(result.headers['set-cookie']).toBeUndefined();
    const none = await http(local.httpURL, { headers: { 'Sec-Fetch-Site': 'none', 'Content-Length': '0' } });
    expect(none.status).toBe(200);
  });
  it.each(['evil.example', 'localhost', 'dsh-' + 'a'.repeat(48) + '.localhost', '127.0.0.1:0', '127.0.0.1:80', '127.0.0.1', '127.0.0.1:00000'])('denies bootstrap Host %s without leaking the secret', async host => {
    const local = await endpoint();
    const result = await http(local.httpURL, { headers: { Host: host } });
    expect(result.status).toBe(403); expect(result.body).toBe(''); expect(result.headers.connection).toBe('close');
    expect(result.body).not.toContain(local.token);
  });
  it.each([{ Origin: 'http://evil.example' }, { Origin: '' }, { 'Sec-Fetch-Site': 'cross-site' }, { 'Sec-Fetch-Site': 'same-site' }, { 'Sec-Fetch-Site': 'same-origin' }, { 'Sec-Fetch-Site': '' }])('rejects browser bootstrap headers %j', async headers => {
    const local = await endpoint(); const result = await http(local.httpURL, { headers });
    expect(result.status).toBe(403); expect(result.body).toBe(''); expect(result.headers.connection).toBe('close');
  });
  it('rejects GET/preflight, body bytes, chunked framing and query secrets; closes rejected requests', async () => {
    const local = await endpoint();
    for (const method of ['GET', 'OPTIONS', 'PUT']) expect((await http(local.httpURL, { method })).status).toBe(403);
    for (const headers of [{ 'Content-Length': '1' }, { 'Transfer-Encoding': 'chunked' }]) {
      const result = await http(local.httpURL, { headers, body: 'x' });
      expect(result.status).toBe(400); expect(result.body).toBe(''); expect(result.headers.connection).toBe('close');
    }
    expect((await http(local.httpURL + '?token=forbidden')).status).toBe(404);
  });
  it('rejects duplicate/missing Host, duplicate browser headers and Expect without returning a secret', async () => {
    const local = await endpoint(), host = `Host: ${new URL(local.url).host}`;
    for (const headers of [[host, host], []]) {
      const response = await rawHTTP(local.httpURL, headers);
      // Node may reject missing/duplicate Host during HTTP parsing, before our handler.
      expect(response).toMatch(/^HTTP\/1\.1 (400|403)/); expect(response).not.toContain(local.token);
    }
    for (const headers of [[host, 'Origin:', 'Origin:'], [host, 'Sec-Fetch-Site: none', 'Sec-Fetch-Site: none']]) {
      const response = await rawHTTP(local.httpURL, headers);
      expect(response).toMatch(/^HTTP\/1\.1 403/); expect(response).not.toContain(local.token);
    }
    const expected = await http(local.httpURL, { headers: { Expect: '100-continue', 'Content-Length': '0' } });
    expect(expected.status).toBe(400); expect(expected.body).toBe(''); expect(expected.headers.connection).toBe('close');
  });
  it('limits bootstrap to ten requests per rolling second across fresh loopback sockets', async () => {
    const local = await endpoint();
    const results = await Promise.all(Array.from({ length: 11 }, () => http(local.httpURL)));
    expect(results.filter(result => result.status === 200)).toHaveLength(10);
    expect(results.filter(result => result.status === 429)).toHaveLength(1);
    const limited = results.find(result => result.status === 429)!;
    expect(limited.body).toBe(''); expect(limited.headers.connection).toBe('close');
  });
  it('requires endpoint WS exact Host, absent Origin/browser site and bearer secret, without URL exemptions', async () => {
    const local = await endpoint(), valid = { Authorization: `Bearer ${local.token}` };
    for (const headers of [ {}, { Authorization: 'Bearer ' + '0'.repeat(48) }, { ...valid, Host: 'evil.example' },
      { ...valid, Host: '127.0.0.1:0' }, { ...valid, Host: `dsh-${'a'.repeat(48)}.localhost:${new URL(local.url).port}` },
      { ...valid, Origin: 'http://127.0.0.1' }, { ...valid, Origin: '' }, { ...valid, 'Sec-Fetch-Site': 'cross-site' } ]) {
      expect(await rejectedWS(local.url, headers)).toBe(403);
    }
    expect(await rejectedWS(local.url + '?token=' + local.token, valid)).toBe(403);
    const registered = client(local); await registered.link.connect(); expect(registered.errors).toEqual([]);
  });
  it('restricts localHostHeader to exact current-preview-style host and same numeric loopback WS port', () => {
    const host = `dsh-${'a'.repeat(48)}.localhost:58901`, base = { url: 'ws://127.0.0.1:58901/desktop-link/v1', token: 'x'.repeat(48) };
    for (const url of ['wss://127.0.0.1:58901/desktop-link/v1', 'ws://localhost:58901/desktop-link/v1', 'ws://[::1]:58901/desktop-link/v1', 'ws://127.0.0.1:58902/desktop-link/v1',
      'ws://127.1:58901/desktop-link/v1', 'ws://0x7f000001:58901/desktop-link/v1', 'ws://2130706433:58901/desktop-link/v1', 'ws://127.0.0.1:058901/desktop-link/v1']) {
      expect(() => client({ ...base, url, localHostHeader: host })).toThrow(/Local Host override/);
    }
    for (const localHostHeader of ['', host.replace('dsh-', 'evil-'), host.replace('a', 'A'), host.replace('.localhost:', '.example:'), host.replace('58901', '058901'), host + '\r\nOrigin: bad']) {
      expect(() => client({ ...base, localHostHeader })).toThrow(/Local Host override/);
    }
    for (const url of ['ws://example.com:58901/desktop-link/v1', base.url + '?token=secret', base.url + '#secret', base.url.replace('127.0.0.1', 'user:pass@127.0.0.1')]) {
      expect(() => client({ ...base, url, localHostHeader: host })).toThrow(/WSS|credentials/);
    }
    expect(() => client({ ...base, localHostHeader: host })).not.toThrow();
    expect(() => client({ url: 'wss://example.com/desktop-link/v1', token: base.token })).not.toThrow();
  });
  it('uses real forwarded HTTP/WS Host without Origin or URL secret and still requires both Noise pins, never auto-grants', async () => {
    const local = await endpoint(), remote = await preview(local.url);
    expect((await http(remote.httpURL)).status).toBe(403);
    const bootstrap = await http(remote.httpURL, { headers: { Host: remote.localHostHeader } });
    expect(bootstrap.status).toBe(200);
    const returned = JSON.parse(bootstrap.body) as { version: number; token: string; device: DeviceDescriptor };
    expect(returned.device).toEqual(descriptor(local.device));
    const viewerIdentity = identity(), viewerPins: DeviceDescriptor[] = [], hostPins: DeviceDescriptor[] = [];
    const host = client(local, local.device, hostPins);
    const options = { url: remote.url, token: returned.token, localHostHeader: remote.localHostHeader };
    const viewer = client(options, viewerIdentity, viewerPins);
    options.localHostHeader = 'evil.example'; // Validated value is immutable inside RelayClient.
    await Promise.all([host.link.connect(), viewer.link.connect()]);
    await expect.poll(() => viewer.link.devices.length).toBe(1);
    expect(viewer.link.devices[0]).toEqual(returned.device);
    await expect(viewer.link.requestPeer(local.device.id)).rejects.toThrow(/explicitly pinned/);
    viewerPins.push(returned.device);
    await expect(viewer.link.requestPeer(local.device.id)).rejects.toThrow(/disconnected|pinned/);
    expect(viewer.channels).toEqual([]); expect(host.channels).toEqual([]); expect(host.messages).toEqual([]);
    hostPins.push(descriptor(viewerIdentity));
    await viewer.link.requestPeer(local.device.id);
    await expect.poll(() => host.channels.length).toBe(2);
    expect(viewer.channels).toEqual(['control', 'media']); expect(host.channels).toEqual(['control', 'media']);
    expect(viewer.messages).toEqual([]); expect(host.messages).toEqual([]);
    await viewer.link.send(local.device.id, { type: 'request', requestId: 'native-review-still-required', mode: 'view' });
    await expect.poll(() => host.messages.length).toBe(1);
    expect(host.messages).toEqual([{ type: 'request', requestId: 'native-review-still-required', mode: 'view' }]);
    expect(viewer.messages.some(message => message.type === 'grant')).toBe(false);
    const forwarded = remote.seen.filter(request => request.host === remote.localHostHeader);
    expect(forwarded).toHaveLength(2);
    expect(forwarded.every(request => request.origin === undefined && !request.url?.includes(returned.token) && !request.url?.includes('?'))).toBe(true);
    expect(forwarded.find(request => request.url === '/desktop-link/v1')?.authorization).toBe(`Bearer ${returned.token}`);
    await local.close(); await expect.poll(() => viewer.disconnects.includes(undefined)).toBe(true);
    await expect(viewer.link.send(local.device.id, { type: 'heartbeat', sessionId: 'closed' })).rejects.toThrow(/ready/);
  });
});
