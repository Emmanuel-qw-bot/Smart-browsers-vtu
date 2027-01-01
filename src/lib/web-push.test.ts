import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDecipheriv, createECDH, createHmac, hkdfSync, webcrypto } from 'node:crypto';
import { decodeBase64, encodeBase64, encryptPushPayload, isAllowedPushEndpoint, loadPushConfiguration, sendPushBatch, sendWebPush } from './web-push.server';
import { subscriptionMatchesKey } from './push-registration';

vi.stubGlobal('crypto', webcrypto);
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });
async function configure() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const publicKey = encodeBase64(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)));
  const privateJwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  vi.stubEnv('VAPID_PUBLIC_KEY', publicKey);
  vi.stubEnv('VAPID_PRIVATE_KEY', privateJwk.d ?? '');
  return loadPushConfiguration();
}
function phone() {
  const receiver = createECDH('prime256v1'); receiver.generateKeys();
  return { receiver, endpoint: 'https://fcm.googleapis.com/fcm/send/test-only', p256dh: receiver.getPublicKey().toString('base64url'), auth: Buffer.alloc(16, 7).toString('base64url') };
}

describe('phone notification configuration', () => {
  it('reads keys inside the request and rejects missing keys', async () => {
    vi.stubEnv('VAPID_PUBLIC_KEY', ''); vi.stubEnv('VAPID_PRIVATE_KEY', '');
    await expect(loadPushConfiguration()).rejects.toThrow('not configured');
    expect((await configure()).publicKey).toHaveLength(87);
  });
  it('rejects a mismatched public/private pair', async () => {
    const first = await configure(); const other = await configure();
    vi.stubEnv('VAPID_PUBLIC_KEY', first.publicKey);
    await expect(loadPushConfiguration()).rejects.toThrow('do not match');
    vi.stubEnv('VAPID_PUBLIC_KEY', other.publicKey);
  });
  it('recognizes old browser keys so the phone can renew registration', async () => {
    const config = await configure();
    const options = { userVisibleOnly: true, applicationServerKey: new Uint8Array(decodeBase64(config.publicKey)).buffer };
    expect(subscriptionMatchesKey({ options }, config.publicKey)).toBe(true);
    const other = await configure();
    expect(subscriptionMatchesKey({ options }, other.publicKey)).toBe(false);
    expect(subscriptionMatchesKey({ options: { ...options, applicationServerKey: null } }, config.publicKey)).toBe(false);
  });
});

describe('encrypted Web Push', () => {
  it('produces a payload that an independent RFC 8291 receiver can decrypt', async () => {
    const subscription = phone(); const payload = JSON.stringify({ title: 'Test', body: 'Hello' });
    const encrypted = Buffer.from(await encryptPushPayload(subscription.p256dh, subscription.auth, payload));
    expect(encrypted.readUInt32BE(16)).toBe(4096);
    expect(encrypted[20]).toBe(65);
    const serverPublic = encrypted.subarray(21, 86);
    const shared = subscription.receiver.computeSecret(serverPublic);
    const authPrk = createHmac('sha256', Buffer.from(subscription.auth, 'base64url')).update(shared).digest();
    const info = Buffer.concat([Buffer.from('WebPush: info\0'), subscription.receiver.getPublicKey(), serverPublic, Buffer.from([1])]);
    const ikm = createHmac('sha256', authPrk).update(info).digest();
    const salt = encrypted.subarray(0, 16);
    const cek = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
    const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
    const ciphertext = encrypted.subarray(86);
    const decipher = createDecipheriv('aes-128-gcm', cek, nonce);
    decipher.setAuthTag(ciphertext.subarray(-16));
    const plaintext = Buffer.concat([decipher.update(ciphertext.subarray(0, -16)), decipher.final()]);
    expect(plaintext.subarray(0, -1).toString()).toBe(payload);
    expect(plaintext[plaintext.length - 1]).toBe(2);
  });
  it('signs a verifiable VAPID JWT and counts only service acceptance', async () => {
    const config = await configure(); const subscription = phone();
    const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 201 }));
    expect(await sendWebPush(subscription, { title: 'Test', body: 'Message' }, config)).toEqual({ success: true, status: 201, reason: '' });
    const init = request.mock.calls[0]?.[1];
    const authorization = (init?.headers as Record<string, string>)['Authorization'] ?? '';
    const jwt = /t=([^,]+)/.exec(authorization)?.[1] ?? '';
    const [head, claims, signature] = jwt.split('.');
    expect(JSON.parse(Buffer.from(claims ?? '', 'base64url').toString()).aud).toBe('https://fcm.googleapis.com');
    const verify = await crypto.subtle.importKey('raw', new Uint8Array(decodeBase64(config.publicKey)).buffer, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, verify, new Uint8Array(decodeBase64(signature ?? '')).buffer, new TextEncoder().encode(`${head}.${claims}`))).toBe(true);
    expect(init?.redirect).toBe('error');
  });
  it.each([401, 403, 404, 410, 429, 500])('never reports HTTP %i as a successful delivery', async status => {
    const config = await configure();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status }));
    const result = await sendWebPush(phone(), { title: 'Test', body: 'Message' }, config);
    expect(result.success).toBe(false); expect(result.status).toBe(status); expect(result.reason.length).toBeGreaterThan(0);
  });
  it('blocks private hosts and deceptive endpoints without making a network call', async () => {
    const config = await configure(); const request = vi.spyOn(globalThis, 'fetch');
    for (const endpoint of ['https://127.0.0.1/push', 'https://fcm.googleapis.com.evil.test/push', 'https://fcm.googleapis.com:444/push', 'https://user:pass@fcm.googleapis.com/push', 'http://fcm.googleapis.com/push']) {
      expect(isAllowedPushEndpoint(endpoint)).toBe(false);
      expect((await sendWebPush({ ...phone(), endpoint }, { title: 'Test', body: 'Message' }, config)).success).toBe(false);
    }
    expect(request).not.toHaveBeenCalled();
  });
  it('handles network failures without claiming success or exposing subscription details', async () => {
    const config = await configure();
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('secret endpoint details'));
    const result = await sendWebPush(phone(), { title: 'Test', body: 'Message' }, config);
    expect(result.success).toBe(false); expect(result.reason).not.toContain('secret endpoint');
  });
  it('limits sends to four in flight', async () => {
    const config = await configure(); let pending = 0, peak = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      pending++; peak = Math.max(peak, pending);
      await new Promise(resolve => setTimeout(resolve, 5)); pending--;
      return new Response(null, { status: 201 });
    });
    const results = await sendPushBatch(Array.from({ length: 9 }, phone), { title: 'Test', body: 'Message' }, config);
    expect(results).toHaveLength(9); expect(results.every(r => r.success)).toBe(true); expect(peak).toBeLessThanOrEqual(4);
  });
});
