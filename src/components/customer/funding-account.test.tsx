// Synthetic UI fixtures; these tests never contact PaymentPoint.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FundingAccountCard } from "./FundingAccountCard";
import { createMyFundingAccount, getMyFundingAccount } from "@/lib/paymentpoint.functions";

vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/paymentpoint.functions", () => ({ createMyFundingAccount: vi.fn(), getMyFundingAccount: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const base = { live: true, enabled: true, hasCredentials: true, retryAllowed: false, account: null };
const get = vi.mocked(getMyFundingAccount);
const create = vi.mocked(createMyFundingAccount);
const clients: QueryClient[] = [];
const generateButtonName = "Generate My Dedicated PalmPay Account";

async function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  render(<QueryClientProvider client={client}><FundingAccountCard /></QueryClientProvider>);
  await screen.findByRole("button", { name: generateButtonName });
}
async function openKycForm() {
  create.mockRejectedValue(new Error("KYC_REQUIRED"));
  await open();
  fireEvent.click(screen.getByRole("button", { name: generateButtonName }));
  await screen.findByLabelText("Your NIN (11 digits)");
  create.mockClear();
}
function kycForm() {
  const form = screen.getByLabelText("Your NIN (11 digits)").closest("form");
  if (!form) throw new Error("Missing funding form");
  return form;
}
function fill() {
  fireEvent.change(screen.getByLabelText("Your NIN (11 digits)"), { target: { value: "00000000000" } });
  fireEvent.click(screen.getByRole("checkbox"));
}

beforeEach(() => { get.mockReset(); create.mockReset(); get.mockResolvedValue(base); });
afterEach(() => { cleanup(); clients.splice(0).forEach((client) => client.clear()); });

describe("funding account safeguards", () => {
  it("asks for a dedicated account without any identity data first", async () => {
    create.mockRejectedValue(new Error("Definitive test rejection"));
    await open();
    fireEvent.click(screen.getByRole("button", { name: generateButtonName }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create).toHaveBeenCalledWith({ data: {} });
  });
  it("shows a simple failure line instead of the provider's own wording", async () => {
    create.mockRejectedValue(new Error("Failed to create reserved account for bank code 20946."));
    await open();
    fireEvent.click(screen.getByRole("button", { name: generateButtonName }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Failed to create virtual account details.");
    expect(alert).not.toHaveTextContent("20946");
  });
  it("opens the verification form when PaymentPoint asks for KYC", async () => {
    create.mockRejectedValue(new Error("KYC_REQUIRED"));
    await open();
    fireEvent.click(screen.getByRole("button", { name: generateButtonName }));
    await screen.findByLabelText("Your NIN (11 digits)");
    expect(screen.queryByRole("button", { name: generateButtonName })).not.toBeInTheDocument();
  });
  it("does not submit an identity without acknowledgement", async () => {
    await openKycForm();
    fireEvent.change(screen.getByLabelText("Your NIN (11 digits)"), { target: { value: "00000000000" } });
    fireEvent.submit(kycForm());
    expect(create).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Authorize PaymentPoint to verify your own BVN/NIN.");
  });
  it("sends the customer's chosen identity only once during repeated submissions", async () => {
    create.mockImplementation(() => new Promise(() => {}));
    await openKycForm();
    fill();
    fireEvent.submit(kycForm());
    fireEvent.submit(kycForm());
    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith({ data: { idType: "nin", idNumber: "00000000000", identityConsent: true } });
  });
  it("rejects an incomplete identity before submission", async () => {
    await openKycForm();
    fill();
    fireEvent.change(screen.getByLabelText("Your NIN (11 digits)"), { target: { value: "123" } });
    fireEvent.submit(kycForm());
    expect(create).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Enter your own valid 11-digit NIN.");
  });
  it("keeps disabled funding from submitting", async () => {
    get.mockResolvedValue({ ...base, enabled: false });
    await open();
    expect(screen.getByRole("button", { name: generateButtonName })).toBeDisabled();
    expect(create).not.toHaveBeenCalled();
  });
});
