// Shared by the quote form and the quote API, so both accept the same numbers.
const PHONE_ERROR = "Enter a mobile number with at least 8 digits. Spaces are fine.";
const MOBILE_LENGTH_ERROR = "Check the mobile number. It should have 10 digits, starting with 04.";

/** A number pasted from a phone's contacts can carry invisible direction marks and typographic dashes. */
export function cleanQuotePhone(value: string): string {
  return value.replace(/\p{Cf}/gu, "").replace(/[\u2010-\u2015]/g, "-").trim();
}

/**
 * Landlines and overseas numbers only need 8 digits. An Australian mobile must be complete: with a digit
 * missing or one too many, nobody can ring the seller back.
 */
export function quotePhoneError(value: string): string | null {
  const phone = cleanQuotePhone(value);
  const digits = phone.replace(/\D/g, "");
  if (!/^[\d\s()+.-]+$/.test(phone) || digits.length < 8) return PHONE_ERROR;
  // An 8-digit number starting with 61 is a local landline, not the country code.
  const national = digits.length > 8 ? digits.replace(/^610?(?=4)/, "0") : digits;
  // Two mobiles in the one box (20 digits) are let through.
  if (national.startsWith("04") && national.length !== 10 && national.length < 20) return MOBILE_LENGTH_ERROR;
  return null;
}
