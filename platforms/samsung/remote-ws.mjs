// A tiny WebSocket client for the Samsung remote API (wss://<tv>:8002). Node's built-in WebSocket
// connects but the TV never answers it; this plain one (no extensions, masked frames, answers pings)
// is what worked on a 2018 Samsung TV.
import tls from 'node:tls';
import crypto from 'node:crypto';

function frame(op, payload) {
  const p = Buffer.from(payload), mask = crypto.randomBytes(4);
  const head = p.length < 126
    ? Buffer.from([0x80 | op, 0x80 | p.length])
    : Buffer.from([0x80 | op, 0x80 | 126, p.length >> 8, p.length & 255]);
  const body = Buffer.alloc(p.length);
  for (let i = 0; i < p.length; i++) body[i] = p[i] ^ mask[i % 4];
  return Buffer.concat([head, mask, body]);
}

// connect({ host, path, timeout }) → { certificate, next(): Promise<object | null>, send(obj), close() }; null: the connection ended
// The TV's certificate is signed by nobody a computer knows, so it can't be validated the usual way. path(certificate) gets
// its SHA-256 fingerprint before anything is sent, so the caller sends a secret only to a certificate it has met before.
export function connect({ host, port = 8002, path, timeout = 30000 }) {
  return new Promise((resolve, reject) => {
    const queue = [], waiting = [];
    let upgraded = false, ended = false;
    const s = tls.connect({ host, port, rejectUnauthorized: false }, () => {
      session.certificate = s.getPeerCertificate().fingerprint256;
      s.write(`GET ${path(session.certificate)} HTTP/1.1\r\nHost: ${host}:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n` +
      `Sec-WebSocket-Key: ${crypto.randomBytes(16).toString('base64')}\r\nSec-WebSocket-Version: 13\r\n\r\n`);
    });
    const deliver = (msg) => (waiting.length ? waiting.shift()(msg) : queue.push(msg));
    s.on('data', (d) => {
      if (!upgraded) {
        const end = d.indexOf('\r\n\r\n');
        if (end < 0) return;
        upgraded = true;
        resolve(session);
        d = d.subarray(end + 4);
        if (!d.length) return;
      }
      let len = d[1] & 127, off = 2;
      if (len === 126) { len = d.readUInt16BE(2); off = 4; }
      const payload = d.subarray(off, off + len);
      if ((d[0] & 15) === 9) { s.write(frame(0xA, payload)); return; } // ping → pong
      try { deliver(JSON.parse(payload.toString())); } catch (e) { /* not a JSON text frame */ }
    });
    s.on('error', reject);
    s.on('close', () => {
      ended = true;
      reject(new Error('The TV closed the connection'));   // does nothing once connected
      waiting.splice(0).forEach((r) => r(null));
    });
    s.setTimeout(timeout, () => { s.destroy(); reject(new Error('The TV did not answer on port 8002')); });
    const session = {
      certificate: '',
      next: () => new Promise((r) => (queue.length || ended ? r(queue.shift() || null) : waiting.push(r))),
      send: (obj) => s.write(frame(1, JSON.stringify(obj))),
      close: () => s.end(),
    };
  });
}
