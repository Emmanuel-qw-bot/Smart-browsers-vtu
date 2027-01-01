// RFC 8291 / RFC 8292 using Web Crypto: compatible with the deployed runtime.
export type PushSubscriptionRecord = { endpoint: string; p256dh: string; auth: string };
export type PushPayload = { title: string; body: string; url?: string };
export type PushResult = { success: boolean; status: number; reason: string };
const encoder = new TextEncoder();
const bytes = (value: Uint8Array) => new Uint8Array(value).buffer;
const text = (value: string) => encoder.encode(value);
export function decodeBase64(value: string): Uint8Array {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(normalized + '='.repeat((4 - normalized.length % 4) % 4)), c => c.charCodeAt(0));
}
export function encodeBase64(value: Uint8Array): string {
  return btoa(String.fromCharCode(...value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function concat(...values: Uint8Array[]): Uint8Array {
  const result = new Uint8Array(values.reduce((n, value) => n + value.length, 0));
  let offset = 0;
  for (const value of values) { result.set(value, offset); offset += value.length; }
  return result;
}
async function hmac(key: Uint8Array, input: Uint8Array): Promise<Uint8Array> {
  const imported = await crypto.subtle.importKey('raw', bytes(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', imported, bytes(input)));
}
async function expand(prk: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
  // All Web Push derivations fit in one SHA-256 block.
  return (await hmac(prk, concat(info, new Uint8Array([1])))).slice(0, length);
}
export async function loadPushConfiguration() {
  // Read bindings per request, never at module scope.
  const publicKey = process.env['VAPID_PUBLIC_KEY']?.trim();
  const privateValue = process.env['VAPID_PRIVATE_KEY']?.trim();
  if (!publicKey || !privateValue) throw new Error('Phone alerts are not configured. Add both VAPID keys in Project Settings → Secrets, then publish.');
  try {
    const raw = decodeBase64(publicKey);
    if (raw.length !== 65 || raw[0] !== 4 || decodeBase64(privateValue).length !== 32) throw new Error('format');
    const jwk = { kty: 'EC', crv: 'P-256', x: encodeBase64(raw.slice(1, 33)), y: encodeBase64(raw.slice(33)), d: privateValue };
    const privateKey = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
    const verificationKey = await crypto.subtle.importKey('raw', bytes(raw), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const probe = text('Smart Browsers push configuration check');
    const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, bytes(probe));
    if (!await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, verificationKey, signature, bytes(probe))) throw new Error('mismatch');
    const subject = process.env['VAPID_SUBJECT']?.trim() || 'mailto:support@smartbrowsers.com.ng';
    if (!/^mailto:[^\s@]+@[^\s@]+$/.test(subject) && !/^https:\/\/[^\s]+$/.test(subject)) throw new Error('subject');
    return { publicKey, privateKey, subject };
  } catch {
    throw new Error('The phone-alert keys are invalid or do not match. Replace them with a matching VAPID pair in Project Settings → Secrets, then publish.');
  }
}
export type PushConfiguration = Awaited<ReturnType<typeof loadPushConfiguration>>;
export function isAllowedPushEndpoint(value: string): boolean {
  try {
    const url = new URL(value);
    const host = url.hostname;
    // Subscription URLs are user-controlled; never fetch arbitrary HTTPS hosts.
    return url.protocol === 'https:' && !url.username && !url.password && (!url.port || url.port === '443') && (
      host === 'fcm.googleapis.com' || host === 'android.googleapis.com' ||
      host === 'updates.push.services.mozilla.com' || host.endsWith('.push.services.mozilla.com') ||
      host === 'web.push.apple.com' || host.endsWith('.notify.windows.com')
    );
  } catch { return false; }
}
export function pushStatusReason(status: number): string {
  if (status === 401 || status === 403) return 'The push service rejected the signing keys. Check the matching VAPID pair; phones registered with an older key must register again.';
  if (status === 404 || status === 410) return 'This phone registration has expired. Open Smart Browsers and register notifications again.';
  if (status === 429) return 'The push service is busy. Try again later.';
  if (status === 400) return 'The push service rejected this phone registration. Register the phone again.';
  if (status === 413) return 'The notification is too large. Shorten the message.';
  return 'The push service could not accept the notification. Try again later.';
}
export async function encryptPushPayload(p256dh: string, auth: string, payload: string): Promise<Uint8Array> {
  const receiver = decodeBase64(p256dh);
  const authSecret = decodeBase64(auth);
  if (receiver.length !== 65 || receiver[0] !== 4 || authSecret.length !== 16) throw new Error('Invalid phone encryption keys. Register the phone again.');
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const serverPublic = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const receiverKey = await crypto.subtle.importKey('raw', bytes(receiver), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: receiverKey }, pair.privateKey, 256));
  const authPrk = await hmac(authSecret, shared);
  const ikm = await expand(authPrk, concat(text('WebPush: info\0'), receiver, serverPublic), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmac(salt, ikm);
  const cek = await expand(prk, text('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await expand(prk, text('Content-Encoding: nonce\0'), 12);
  const record = concat(text(payload), new Uint8Array([2]));
  if (record.length + 16 > 4096) throw new Error('Notification is too large.');
  const key = await crypto.subtle.importKey('raw', bytes(cek), 'AES-GCM', false, ['encrypt']);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: bytes(nonce) }, key, bytes(record)));
  const rs = new Uint8Array(4); new DataView(rs.buffer).setUint32(0, 4096);
  return concat(salt, rs, new Uint8Array([65]), serverPublic, ciphertext);
}
export async function sendWebPush(subscription: PushSubscriptionRecord, payload: PushPayload, config: PushConfiguration): Promise<PushResult> {
  if (!isAllowedPushEndpoint(subscription.endpoint)) return { success: false, status: 400, reason: 'Unsupported phone push service. Register using a supported browser.' };
  try {
    const header = encodeBase64(text(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
    const claims = encodeBase64(text(JSON.stringify({ aud: new URL(subscription.endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60, sub: config.subject })));
    const input = `${header}.${claims}`;
    const signature = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, config.privateKey, bytes(text(input))));
    const body = await encryptPushPayload(subscription.p256dh, subscription.auth, JSON.stringify(payload));
    const response = await fetch(subscription.endpoint, {
      method: 'POST', redirect: 'error', headers: {
        Authorization: `vapid t=${input}.${encodeBase64(signature)}, k=${config.publicKey}`,
        'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'normal',
      }, body: bytes(body), signal: AbortSignal.timeout(10000),
    });
    const status = response.status;
    await response.body?.cancel();
    return { success: status >= 200 && status < 300, status, reason: status >= 200 && status < 300 ? '' : pushStatusReason(status) };
  } catch (error) {
    // Never log endpoints, encryption keys, provider bodies, or secret values.
    return { success: false, status: 0, reason: error instanceof DOMException && error.name === 'TimeoutError' ? 'The push service timed out. Acceptance is unconfirmed; avoid immediately resending the same alert.' : 'Could not send to this phone. Check the connection and register the phone again.' };
  }
}
export async function sendPushBatch(subscriptions: PushSubscriptionRecord[], payload: PushPayload, config: PushConfiguration) {
  const results: PushResult[] = [];
  // At most four simultaneous fetches; bounded to one caller's request.
  for (let offset = 0; offset < subscriptions.length; offset += 4) {
    results.push(...await Promise.all(subscriptions.slice(offset, offset + 4).map(s => sendWebPush(s, payload, config))));
  }
  return results;
}
