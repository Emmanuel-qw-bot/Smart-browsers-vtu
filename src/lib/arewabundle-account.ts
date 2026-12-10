// Only this projection may leave the server. Never expose the account response.
export function readArewabundleAccount(value: unknown) {
  if (typeof value !== "object" || value === null || !("AccessToken" in value) ||
      typeof value.AccessToken !== "string" || !value.AccessToken.trim()) {
    throw new Error("Arewabundle did not return a valid access token.");
  }
  const rawBalance = "balance" in value ? value.balance : null;
  const balance = typeof rawBalance === "number"
    ? rawBalance
    : typeof rawBalance === "string" && rawBalance.trim() !== ""
      ? Number(rawBalance.replace(/,/g, "").trim())
      : NaN;
  return {
    accessToken: value.AccessToken.trim(),
    balanceNaira: Number.isFinite(balance) && balance >= 0 ? balance : null,
  };
}