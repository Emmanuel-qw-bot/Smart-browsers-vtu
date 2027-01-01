import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminPushBroadcast } from './AdminPushBroadcast';
const mocks = vi.hoisted(() => ({ stats: vi.fn(), test: vi.fn(), broadcast: vi.fn(), success: vi.fn(), error: vi.fn() }));
vi.mock('@tanstack/react-start', () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock('@/lib/push-notifications.functions', () => ({ getAdminPushStats: mocks.stats, testMyPushNotification: mocks.test, broadcastPushNotification: mocks.broadcast }));
vi.mock('sonner', () => ({ toast: { success: mocks.success, error: mocks.error } }));
async function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><AdminPushBroadcast /></QueryClientProvider>);
  await screen.findByText("5", { selector: "strong" });
}
async function fillAndSend() {
  fireEvent.change(screen.getByLabelText('Notification title', { exact: true }), { target: { value: 'Test' } });
  fireEvent.change(screen.getByLabelText('Message', { exact: true }), { target: { value: 'Example message' } });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^Broadcast\ to\ All\ Registered\ Phones$/ })); });
}
beforeEach(() => { vi.clearAllMocks(); mocks.stats.mockResolvedValue({ registeredDevices: 5, configurationError: '' }); });
afterEach(cleanup);
describe('admin push delivery reporting', () => {
  it('reports failed delivery instead of a false success and preserves the message', async () => {
    mocks.broadcast.mockResolvedValue({ total: 5, delivered: 0, expired: 0, failed: 5, errors: ['Signing keys rejected.'], nextCursor: null });
    await mount(); await fillAndSend();
    expect(await screen.findByRole('status')).toHaveTextContent('0 of 5 alerts accepted');
    expect(screen.getByRole('status')).toHaveTextContent('Signing keys rejected.');
    expect(mocks.success).not.toHaveBeenCalled(); expect(mocks.error).toHaveBeenCalled();
    expect(screen.getByLabelText('Message', { exact: true })).toHaveValue('Example message');
  });
  it('continues batches from the returned cursor without resending earlier phones', async () => {
    const cursor = '00000000-0000-4000-8000-000000000001';
    mocks.broadcast.mockResolvedValueOnce({ total: 20, delivered: 20, expired: 0, failed: 0, errors: [], nextCursor: cursor }).mockResolvedValueOnce({ total: 3, delivered: 2, expired: 1, failed: 1, errors: ['Expired.'], nextCursor: null });
    await mount(); await fillAndSend();
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('22 of 23 alerts accepted'));
    expect(mocks.broadcast).toHaveBeenCalledTimes(2);
    expect(mocks.broadcast.mock.calls[0]?.[0].data.cursor).toBeUndefined();
    expect(mocks.broadcast.mock.calls[1]?.[0].data.cursor).toBe(cursor);
  });
  it('shows failed test reasons instead of claiming the phone works', async () => {
    mocks.test.mockResolvedValue({ sent: 0, total: 1, errors: ['This phone registration has expired.'] });
    await mount(); await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^Send\ Test\ Push$/ })); });
    expect(await screen.findByRole('status')).toHaveTextContent('registration has expired');
    expect(mocks.success).not.toHaveBeenCalled();
  });
  it('prevents duplicate sends while a request is pending', async () => {
    let finish!: (value: unknown) => void;
    mocks.broadcast.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    await mount(); await fillAndSend();
    fireEvent.click(screen.getByRole('button', { name: /^Sending\ broadcast…$/ }));
    expect(mocks.broadcast).toHaveBeenCalledTimes(1);
    await act(async () => { finish({ total: 1, delivered: 1, expired: 0, failed: 0, errors: [], nextCursor: null }); });
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('1 of 1 alerts accepted'));
  });
});
