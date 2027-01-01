import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PushNotificationBanner } from './PushNotificationBanner';
const mocks = vi.hoisted(() => ({ config: vi.fn(), upsert: vi.fn(), getUser: vi.fn(), remove: vi.fn(), request: vi.fn() }));
vi.mock('@tanstack/react-start', () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock('@/lib/push-notifications.functions', () => ({ getPushConfiguration: mocks.config }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { auth: { getUser: mocks.getUser }, from: () => ({ upsert: mocks.upsert, delete: () => ({ eq: mocks.remove }) }) } }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const publicBytes = new Uint8Array(65).fill(1); publicBytes[0] = 4;
const publicKey = btoa(String.fromCharCode(...publicBytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
let subscription: any, registration: any;
function permission(value: NotificationPermission) {
  vi.stubGlobal('Notification', { permission: value, requestPermission: mocks.request });
}
beforeEach(() => {
  vi.clearAllMocks(); sessionStorage.clear();
  mocks.config.mockResolvedValue({ publicKey, error: '' });
  mocks.upsert.mockResolvedValue({ error: null });
  mocks.getUser.mockResolvedValue({ data: { user: { id: 'test-owner' } }, error: null });
  mocks.remove.mockResolvedValue({ error: null });
  mocks.request.mockResolvedValue('granted'); permission('default');
  vi.stubGlobal('PushManager', function () {});
  subscription = { endpoint: 'https://fcm.googleapis.com/test-only', options: { userVisibleOnly: true, applicationServerKey: publicBytes.buffer }, getKey: () => new Uint8Array(16).fill(7).buffer, unsubscribe: vi.fn().mockResolvedValue(true) };
  registration = { pushManager: { getSubscription: vi.fn().mockResolvedValue(subscription), subscribe: vi.fn().mockResolvedValue(subscription) }, showNotification: vi.fn().mockResolvedValue(undefined) };
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { ready: Promise.resolve(registration) } });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
describe('phone registration safety', () => {
  it('does not request notification permission without a customer tap', async () => {
    render(<PushNotificationBanner />);
    await screen.findByRole('button', { name: /^Turn\ on\ Notifications$/ });
    expect(mocks.request).not.toHaveBeenCalled(); expect(mocks.upsert).not.toHaveBeenCalled();
  });
  it('resaves an already permitted phone before hiding the prompt', async () => {
    permission('granted'); render(<PushNotificationBanner />);
    await waitFor(() => expect(mocks.upsert).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Register\ This\ Phone$/ })).not.toBeInTheDocument());
    expect(mocks.request).not.toHaveBeenCalled();
  });
  it('keeps registration available when browser permission exists but saving failed', async () => {
    permission('granted'); mocks.upsert.mockResolvedValue({ error: { message: 'denied' } });
    render(<PushNotificationBanner />);
    expect(await screen.findByRole('alert')).toHaveTextContent('this phone could not be saved');
    expect(screen.getByRole('button', { name: /^Register\ This\ Phone$/ })).toBeEnabled();
  });
  it('renews an old-key subscription only after a deliberate tap', async () => {
    permission('granted'); subscription.options.applicationServerKey = new Uint8Array(65).fill(2).buffer;
    const fresh = { ...subscription, endpoint: 'https://fcm.googleapis.com/fresh-test-only', options: { userVisibleOnly: true, applicationServerKey: publicBytes.buffer } };
    registration.pushManager.subscribe.mockResolvedValue(fresh);
    render(<PushNotificationBanner />);
    const button = await screen.findByRole('button', { name: /^Register\ This\ Phone$/ });
    await waitFor(() => expect(mocks.config).toHaveBeenCalled());
    expect(subscription.unsubscribe).not.toHaveBeenCalled();
    fireEvent.click(button);
    await waitFor(() => expect(registration.pushManager.subscribe).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mocks.upsert).toHaveBeenCalledWith(expect.objectContaining({ endpoint: fresh.endpoint, user_id: 'test-owner' }), { onConflict: 'endpoint' }));
    expect(subscription.unsubscribe).toHaveBeenCalledTimes(1);
    expect(mocks.remove).toHaveBeenCalledWith('endpoint', subscription.endpoint);
  });
  it('never displays registration success when notification configuration is unavailable', async () => {
    mocks.config.mockResolvedValue({ publicKey: '', error: 'Phone alerts are temporarily unavailable.' });
    render(<PushNotificationBanner />);
    fireEvent.click(await screen.findByRole('button', { name: /^Turn\ on\ Notifications$/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('temporarily unavailable');
    expect(mocks.upsert).not.toHaveBeenCalled(); expect(registration.showNotification).not.toHaveBeenCalled();
  });
  it('does not subscribe when notification permission is denied', async () => {
    mocks.request.mockResolvedValue('denied'); render(<PushNotificationBanner />);
    fireEvent.click(await screen.findByRole('button', { name: /^Turn\ on\ Notifications$/ }));
    await waitFor(() => expect(screen.getByRole('button', { name: /^Turn\ on\ Notifications$/ })).toBeDisabled());
    expect(registration.pushManager.subscribe).not.toHaveBeenCalled(); expect(mocks.upsert).not.toHaveBeenCalled();
  });
});
