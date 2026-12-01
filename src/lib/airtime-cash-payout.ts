export function calculateAirtimeCashPayout(amountNaira: number, feePercent: number) {
  if (!Number.isSafeInteger(amountNaira) || amountNaira <= 0 || !Number.isFinite(feePercent) || feePercent < 0 || feePercent >= 100) {
    throw new Error("Invalid conversion amount or fee.");
  }
  const payout = Math.floor(amountNaira * (100 - feePercent) / 100);
  if (payout < 1) throw new Error("Payout amount is too small.");
  return payout;
}