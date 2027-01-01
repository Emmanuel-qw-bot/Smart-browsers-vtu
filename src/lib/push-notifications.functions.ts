import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

async function requirePushAdmin(context: { supabase: any; userId: string }) {
  const { data, error } = await context.supabase.rpc('has_role', { _user_id: context.userId, _role: 'admin' });
  if (error || data !== true) throw new Error('Administrator permission required.');
}

export const getPushConfiguration = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const { loadPushConfiguration } = await import('./web-push.server');
    try {
      const config = await loadPushConfiguration();
      // The public key is deliberately public; never return the private key.
      return { publicKey: config.publicKey, error: '' };
    } catch {
      return { publicKey: '', error: 'Phone alerts are temporarily unavailable. Please try again later.' };
    }
  });

export const getAdminPushStats = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requirePushAdmin(context);
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { loadPushConfiguration } = await import('./web-push.server');
    const { count, error } = await (supabaseAdmin as any).from('push_subscriptions').select('id', { count: 'exact', head: true });
    if (error) throw new Error('Could not load registered device count.');
    let configurationError = '';
    try { await loadPushConfiguration(); } catch (e) { configurationError = e instanceof Error ? e.message : 'Phone alerts are not configured.'; }
    return { registeredDevices: count ?? 0, configurationError };
  });

export const testMyPushNotification = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requirePushAdmin(context);
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { loadPushConfiguration, sendPushBatch } = await import('./web-push.server');
    const config = await loadPushConfiguration();
    const db = supabaseAdmin as any;
    const { data: subscriptions, error } = await db.from('push_subscriptions').select('endpoint,p256dh,auth').eq('user_id', context.userId).order('id').limit(20);
    if (error) throw new Error('Could not load your registered phone.');
    if (!subscriptions?.length) throw new Error('No phone is registered to your admin account. Register this phone from your customer dashboard first.');
    const results = await sendPushBatch(subscriptions, {
      title: 'Test Alert: Smart Browsers ⚡', body: 'This is your Smart Browsers test notification.', url: '/app/wallet',
    }, config);
    const sent = results.filter(r => r.success).length;
    for (let i = 0; i < results.length; i++) {
      const result = results[i];
      if (result?.status === 404 || result?.status === 410) await db.from('push_subscriptions').delete().eq('endpoint', subscriptions[i]?.endpoint);
    }
    return { success: sent > 0, sent, total: subscriptions.length, errors: [...new Set(results.filter(r => !r.success).map(r => r.reason))] };
  });

export const broadcastPushNotification = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({
    title: z.string().trim().min(1).max(80), body: z.string().trim().min(1).max(200),
    url: z.string().trim().max(300).optional(), cursor: z.string().uuid().optional(),
  }).parse(input))
  .handler(async ({ data, context }) => {
    await requirePushAdmin(context);
    const targetUrl = data.url || '/app/dashboard';
    if (!targetUrl.startsWith('/') || targetUrl.startsWith('//') || targetUrl.includes('\\')) throw new Error('Notification link must be a same-site path beginning with /.');
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { loadPushConfiguration, sendPushBatch } = await import('./web-push.server');
    const config = await loadPushConfiguration();
    const db = supabaseAdmin as any;
    let query = db.from('push_subscriptions').select('id,endpoint,p256dh,auth').order('id').limit(20);
    if (data.cursor) query = query.gt('id', data.cursor);
    const { data: subscriptions, error } = await query;
    if (error) throw new Error('Could not load registered customer phones.');
    if (!subscriptions?.length && !data.cursor) throw new Error('No registered customer phones found.');
    const results = await sendPushBatch(subscriptions ?? [], { title: data.title, body: data.body, url: targetUrl }, config);
    let expired = 0;
    for (let i = 0; i < results.length; i++) {
      const result = results[i];
      if (result?.status === 404 || result?.status === 410) {
        const { error: deleteError } = await db.from('push_subscriptions').delete().eq('id', subscriptions[i]?.id);
        if (!deleteError) expired++;
      }
    }
    const delivered = results.filter(r => r.success).length;
    return {
      success: delivered > 0, total: results.length, delivered, expired, failed: results.length - delivered,
      errors: [...new Set(results.filter(r => !r.success).map(r => r.reason))],
      nextCursor: subscriptions?.length === 20 ? String(subscriptions[subscriptions.length - 1].id) : null,
    };
  });
