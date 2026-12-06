// Synthetic UI fixtures; these tests never contact PaymentPoint.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FundingAccountCard } from "./FundingAccountCard";
import { createMyFundingAccount, getMyFundingAccount } from "@/lib/paymentpoint.functions";

vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/paymentpoint.functions", () => ({ createMyFundingAccount: vi.fn(), getMyFundingAccount: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const base = { live: true, enabled: true, hasCredentials: true, retryAllowed: false, account: null };
const get = vi.mocked(getMyFundingAccount);
const create = vi.mocked(createMyFundingAccount);
const clients: QueryClient[] = [];
async function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  render(<QueryClientProvider client={client}><FundingAccountCard /></QueryClientProvider>);
  await screen.findByRole("spinbutton");
}
function fill() {
  fireEvent.change(screen.getByLabelText("Your NIN (11 digits)"), { target: { value: "00000000000" } });
  fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "1000" } });
  fireEvent.click(screen.getByRole("checkbox"));
}

beforeEach(() => { get.mockReset(); create.mockReset(); get.mockResolvedValue(base); });
afterEach(() => { cleanup(); clients.splice(0).forEach((client) => client.clear()); });

describe("funding account safeguards", () => {
  it("does not submit an identity without acknowledgement", async () => {
    await open();
    fireEvent.change(screen.getByLabelText("Your NIN (11 digits)"), { target: { value: "00000000000" } });
    fireEvent.submit(screen.getByRole("spinbutton").closest("form") as HTMLFormElement);
    expect(create).not.toHaveBeenCalled();
  });
  it("sends the customer's chosen identity and amount only once during repeated submissions", async () => {
    create.mockImplementation(() => new Promise(() => {}));
    await open(); fill();
    const form = screen.getByRole("spinbutton").closest("form");
    if (!form) throw new Error("Missing funding form");
    fireEvent.submit(form); fireEvent.submit(form);
    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith({ data: { idType: "nin", idNumber: "00000000000", amountNaira: 1000, identityConsent: true } });
    expect(screen.getByLabelText("Your NIN (11 digits)")).toHaveValue("");
  });
  it("keeps disabled funding from submitting", async () => {
    get.mockResolvedValue({ ...base, enabled: false });
    await open(); fill();
    expect(screen.getByRole("button", { name: "Generate OPay funding account" })).toBeDisabled();
    expect(create).not.toHaveBeenCalled();
  });
  it("allows correcting and retrying after a definitive rejection", async () => {
    create.mockRejectedValue(new Error("Definitive test rejection"));
    await open(); fill();
    fireEvent.click(screen.getByRole("button", { name: "Generate OPay funding account" }));
    await waitFor(() => expect(screen.getByRole("spinbutton")).not.toBeDisabled());
    fill();
    // The checkbox was retained; restore acknowledgement after fill toggles it.
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Generate OPay funding account" }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
  });
  it("rejects invalid funding amounts before submission", async () => {
    await open(); fill();
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "0" } });
    const form = screen.getByRole("spinbutton").closest("form");
    if (!form) throw new Error("Missing funding form");
    fireEvent.submit(form);
    expect(create).not.toHaveBeenCalled();
  });
});