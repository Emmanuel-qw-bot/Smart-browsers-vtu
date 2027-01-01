export function pushKeyBytes(value: string): Uint8Array {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base64 + '='.repeat((4 - base64.length % 4) % 4)), c => c.charCodeAt(0));
}
export function subscriptionMatchesKey(subscription: Pick<PushSubscription, 'options'>, publicKey: string): boolean {
  const registered = subscription.options.applicationServerKey;
  if (!registered) return false;
  const current = new Uint8Array(registered);
  const expected = pushKeyBytes(publicKey);
  return current.length === expected.length && current.every((value, index) => value === expected[index]);
}
export async function notificationWorker(): Promise<ServiceWorkerRegistration> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('Phone alerts could not start. Reload Smart Browsers and try again.')), 8000); }),
    ]);
  } finally { if (timer) clearTimeout(timer); }
}
