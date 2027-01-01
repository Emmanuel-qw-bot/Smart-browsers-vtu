import { createServerFn } from "@tanstack/react-start";
import {
  createCipheriv,
  createECDH,
  createHmac,
  createPrivateKey,
  createPublicKey,
  sign,
  randomBytes,
} from "node:crypto";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const VAPID_PUBLIC_KEY = process.env["VAPID_PUBLIC_KEY"];
const VAPID_PRIVATE_KEY = process.env["VAPID_PRIVATE_KEY"];
const VAPID_SUBJECT = process.env["VAPID_SUBJECT"] || "mailto:support@smartbrowsers.com.ng";

function base64UrlToBuffer(value: string): Buffer {
  return Buffer.from(value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4), "base64");
}
function bufferToBase64Url(value: Buffer): string {
  return value.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function hkdfExtract(salt: Buffer, inputKey: Buffer): Buffer {
  return createHmac("sha256", salt).update(inputKey).digest();
}
function hkdfExpand(prk: Buffer, info: Buffer, length: number): Buffer {
  let output = Buffer.alloc(0);
  let previous = Buffer.alloc(0);
  let counter = 1;
  while (output.length < length) {
    previous = createHmac("sha256", prk).update(Buffer.concat([previous, info, Buffer.from([counter++])])).digest();
    output = Buffer.concat([output, previous]);
  }
  return output.subarray(0, length);
}
function getVapidPrivateKey() {
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) {
    throw new Error("Web Push is not configured. Add VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY to server secrets.");
  }
  const publicBytes = base64UrlToBuffer(VAPID_PUBLIC_KEY);
  if (publicBytes.length !== 65 || publicBytes[0] !== 4) {
    throw new Error("VAPID_PUBLIC_KEY must be an uncompressed P-256 public key.");
  }
  const jwk = {
    kty: "EC",
    crv: "P-256",
    x: bufferToBase64Url(publicBytes.subarray(1, 33)),
    y: bufferToBase64Url(publicBytes.subarray(33, 65)),
    d: VAPID_PRIVATE_KEY,
  };
  const privateKey = createPrivateKey({ key: jwk, format: "jwk" });
  const derived = createPublicKey(privateKey).export({ format: "jwk" });
  if (derived.x !== jwk.x || derived.y !== jwk.y) {
    throw new Error("The configured VAPID public and private keys do not match.");
  }
  return { privateKey, publicBytes };
}
function createVapidJwt(audience: string): string {
  const { privateKey } = getVapidPrivateKey();
  const header = bufferToBase64Url(Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = bufferToBase64Url(Buffer.from(JSON.stringify({
    aud: audience,
    exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60,
    sub: VAPID_SUBJECT,
  })));
  const input = `${header}.${claims}`;
  const signature = sign("sha256", Buffer.from(input), { key: privateKey, dsaEncoding: "ieee-p1363" });
  return `${input}.${bufferToBase64Url(signature)}`;
}

// RFC 8291 aes128gcm record encryption for browser PushSubscription keys.
function encryptPayload(p256dh: string, auth: string, payload: string): Buffer {
  const userPublic = base64UrlToBuffer(p256dh);
  const authSecret = base64UrlToBuffer(auth);
  if (userPublic.length !== 65 || authSecret.length !== 16) {
    throw new Error("The saved browser push subscription keys are invalid.");
  }

  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const serverPublic = ecdh.getPublicKey();
  const sharedSecret = ecdh.computeSecret(userPublic);

  const authPrk = hkdfExtract(authSecret, sharedSecret);
  const keyInfo = Buffer.concat([
    Buffer.from("WebPush: info\0", "utf8"),
    userPublic,
    serverPublic,
  ]);
  const inputKeyMaterial = hkdfExpand(authPrk, keyInfo, 32);

  const salt = randomBytes(16);
  const contentPrk = hkdfExtract(salt, inputKeyMaterial);
  const cek = hkdfExpand(contentPrk, Buffer.from("Content-Encoding: aes128gcm\0", "utf8"), 16);
  const nonce = hkdfExpand(contentPrk, Buffer.from("Content-Encoding: nonce\0", "utf8"), 12);

  const record = Buffer.concat([Buffer.from(payload, "utf8"), Buffer.from([2])]);
  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  const encrypted = Buffer.concat([cipher.update(record), cipher.final(), cipher.getAuthTag()]);

  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(4096, 0);
  return Buffer.concat([salt, rs, Buffer.from([serverPublic.length]), serverPublic, encrypted]);
}

export async function sendWebPush(
  subscription: { endpoint: string; p256dh: string; auth: string },
  payload: { title: string; body: string; url?: string },
): Promise<{ success: boolean; status: number }> {
  try {
    const endpoint = new URL(subscription.endpoint);
    if (endpoint.protocol !== "https:") return { success: false, status: 400 };
    const audience = `${endpoint.protocol}//${endpoint.host}`;
    const jwt = createVapidJwt(audience);
    const body = encryptPayload(subscription.p256dh, subscription.auth, JSON.stringify(payload));
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `vapid t=${jwt}, k=${VAPID_PUBLIC_KEY}`,
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: "86400",
        Urgency: "normal",
      },
      body: new Uint8Array(body).buffer,
      signal: AbortSignal.timeout(15000),
    });
    return { success: response.status >= 200 && response.status < 300, status: response.status };
  } catch (error) {
    console.error("[Web Push] Delivery failed:", error);
    return { success: false, status: 500 };
  }
}

async function requirePushAdmin(context: { supabase: any; userId: string }) {
  const { data, error } = await context.supabase.rpc("has_role", {
    _user_id: context.userId,
    _role: "admin",
  });
  if (error || data !== true) throw new Error("Administrator permission required.");
}

async function removeExpiredSubscription(db: any, endpoint: string) {
  await db.from("push_subscriptions").delete().eq("endpoint", endpoint);
}

export const getAdminPushStats = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requirePushAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { count, error } = await (supabaseAdmin as any)
      .from("push_subscriptions").select("id", { count: "exact", head: true });
    if (error) throw new Error("Could not load registered device count.");
    return { registeredDevices: count ?? 0 };
  });

export const testMyPushNotification = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requirePushAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as any;
    const { data: subscriptions, error } = await db
      .from("push_subscriptions").select("endpoint,p256dh,auth").eq("user_id", context.userId);
    if (error) throw new Error("Could not load your registered phone.");
    if (!subscriptions?.length) {
      throw new Error("No phone is registered to your admin account. Enable notifications from your customer dashboard first.");
    }
    let sent = 0;
    for (const subscription of subscriptions) {
      const result = await sendWebPush(subscription, {
        title: "Test Alert: Smart Browsers ⚡",
        body: "Your phone notifications are working. This alert can arrive while the app is closed.",
        url: "/app/wallet",
      });
      if (result.success) sent++;
      else if (result.status === 404 || result.status === 410) {
        await removeExpiredSubscription(db, subscription.endpoint);
      }
    }
    return { success: sent > 0, sent, total: subscriptions.length };
  });

export const broadcastPushNotification = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({
    title: z.string().trim().min(1).max(80),
    body: z.string().trim().min(1).max(200),
    url: z.string().trim().max(300).optional(),
  }).parse(input))
  .handler(async ({ data, context }) => {
    await requirePushAdmin(context);
    const targetUrl = data.url || "/app/dashboard";
    if (!targetUrl.startsWith("/") || targetUrl.startsWith("//") || targetUrl.includes("\\")) {
      throw new Error("Notification link must be a same-site path beginning with /.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as any;
    const { data: subscriptions, error } = await db
      .from("push_subscriptions").select("endpoint,p256dh,auth");
    if (error) throw new Error("Could not load registered customer phones.");
    if (!subscriptions?.length) throw new Error("No registered customer phones found.");
    let delivered = 0;
    let expired = 0;
    for (const subscription of subscriptions) {
      const result = await sendWebPush(subscription, {
        title: data.title,
        body: data.body,
        url: targetUrl,
      });
      if (result.success) delivered++;
      else if (result.status === 404 || result.status === 410) {
        expired++;
        await removeExpiredSubscription(db, subscription.endpoint);
      }
    }
    return { success: true, total: subscriptions.length, delivered, expired };
  });
