/** Normalise a Kenyan mobile number to E.164 (+254XXXXXXXXX), or return null if it isn't one. */
export function normalizeKenyanPhone(input: string): string | null {
  const digits = input.replace(/[\s\-().]/g, "");
  let national: string;
  if (/^\+254\d{9}$/.test(digits)) national = digits.slice(4);
  else if (/^254\d{9}$/.test(digits)) national = digits.slice(3);
  else if (/^0\d{9}$/.test(digits)) national = digits.slice(1);
  else return null;
  // Safaricom/Airtel/Telkom mobile ranges start with 7 or 1.
  if (!/^[71]/.test(national)) return null;
  return `+254${national}`;
}
