import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CustomerDataPlans } from "./CustomerDataPlans";
import { CustomerProducts } from "./CustomerProducts";
import { getCustomerProducts, getRecentPurchaseRecipients, purchaseAirtime, purchaseData } from "@/lib/vtu.functions";

vi.mock("@/lib/vtu.functions", () => ({ getCustomerProducts: vi.fn(), getRecentPurchaseRecipients: vi.fn().mockResolvedValue([]), purchaseData: vi.fn(), purchaseAirtime: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getCustomerProducts).mockResolvedValue({ purchasesAvailable: true, products: [
    { id: "plan", service: "data", network_name: "MTN", plan_name: "1GB", validity: "30 days", selling_price_kobo: 38500, min_amount_kobo: null, max_amount_kobo: null },
  ] } as never);
});
afterEach(cleanup);

function mount(element: React.ReactNode) {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{element}</QueryClientProvider>);
}

function requestIdFrom(input: unknown) {
  if (typeof input !== "object" || input === null || !("data" in input)) return undefined;
  const data = input.data;
  if (typeof data !== "object" || data === null || !("requestId" in data)) return undefined;
  return typeof data.requestId === "string" ? data.requestId : undefined;
}

describe("purchase button duplicate-click protection", () => {
  it("disables data purchase while awaiting a response, blocks repeated clicks, and re-enables after an error", async () => {
    let rejectRequest: (reason: Error) => void = () => { throw new Error("Request not started"); };
    vi.mocked(purchaseData).mockImplementation(() => new Promise((_resolve, reject) => { rejectRequest = reject; }));
    mount(<CustomerDataPlans />);
    const input = await screen.findByLabelText("Recipient Phone Number");
    fireEvent.change(input, { target: { value: "08012345678" } });
    fireEvent.click(screen.getByRole("button", { name: "Buy Now" }));
    const dialog = screen.getByRole("dialog");
    const confirm = within(dialog).getByRole("button", { name: /Confirm & Pay/ });
    fireEvent.click(confirm);
    expect(confirm).toBeDisabled();
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(purchaseData).toHaveBeenCalledTimes(1);
    const originalId = requestIdFrom(vi.mocked(purchaseData).mock.calls[0]?.[0]);
    expect(originalId).toEqual(expect.any(String));
    await act(async () => { rejectRequest(new Error("Test response: rejected")); });
    await waitFor(() => expect(confirm).toBeEnabled());
    vi.mocked(purchaseData).mockRejectedValue(new Error("Test response: rejected again"));
    fireEvent.click(confirm);
    await waitFor(() => expect(purchaseData).toHaveBeenCalledTimes(2));
    expect(requestIdFrom(vi.mocked(purchaseData).mock.calls[1]?.[0])).toBe(originalId);
  });

  it("disables airtime purchase while awaiting a response, blocks repeated clicks, and re-enables after an error", async () => {
    let rejectRequest: (reason: Error) => void = () => { throw new Error("Request not started"); };
    vi.mocked(purchaseAirtime).mockImplementation(() => new Promise((_resolve, reject) => { rejectRequest = reject; }));
    mount(<CustomerProducts service="airtime" />);
    const pay = await screen.findByRole("button", { name: "Pay ₦100 Airtime" });
    await waitFor(() => expect(pay).toBeEnabled());
    fireEvent.change(screen.getByPlaceholderText("Input phone number"), { target: { value: "08012345678" } });
    fireEvent.click(pay);
    const confirm = within(screen.getByRole("dialog")).getByRole("button", { name: "Confirm & Pay" });
    fireEvent.click(confirm);
    expect(confirm).toBeDisabled();
    expect(pay).toBeDisabled();
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(purchaseAirtime).toHaveBeenCalledTimes(1);
    const originalId = requestIdFrom(vi.mocked(purchaseAirtime).mock.calls[0]?.[0]);
    expect(originalId).toEqual(expect.any(String));
    await act(async () => { rejectRequest(new Error("Test response: rejected")); });
    await waitFor(() => expect(confirm).toBeEnabled());
    expect(pay).toBeEnabled();
    vi.mocked(purchaseAirtime).mockRejectedValue(new Error("Test response: rejected again"));
    fireEvent.click(confirm);
    await waitFor(() => expect(purchaseAirtime).toHaveBeenCalledTimes(2));
    expect(requestIdFrom(vi.mocked(purchaseAirtime).mock.calls[1]?.[0])).toBe(originalId);
  });
});