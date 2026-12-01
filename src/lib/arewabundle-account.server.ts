import { readArewabundleAccount } from "./arewabundle-account";

const GATEWAY_URL = "https://connector-gateway.lovable.dev/udc_arewabundle_account";

// Basic credentials are supplied by the linked connector; the returned token
// belongs only to this request, not browser storage or configuration audit.
export async function authenticateArewabundle() {
  const gatewayKey = process.env["LOVABLE_API_KEY"];
  const connectionKey = process.env["UDC_AREWABUNDLE_ACCOUNT_API_KEY"];
  if (!gatewayKey || !connectionKey) throw new Error("Arewabundle connection credentials are not configured.");
  const response = await fetch(`${GATEWAY_URL}/api/user`, {
    method: "POST",
    redirect: "manual",
    signal: AbortSignal.timeout(20000),
    headers: {
      Authorization: `Bearer ${gatewayKey}`,
      "X-Connection-Api-Key": connectionKey,
      Accept: "application/json",
    },
  });
  // Account error bodies can also contain secrets. Consume without logging or
  // forwarding them; retain only the safe HTTP status for administrators.
  if (!response.ok) {
    await response.text();
    throw new Error(`Arewabundle authentication failed (HTTP ${response.status}).`);
  }
  const body: unknown = await response.json().catch(() => null);
  return readArewabundleAccount(body);
}