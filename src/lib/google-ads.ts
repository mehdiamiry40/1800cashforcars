// Only these two fields from an accepted quote are eligible for Google Ads matching.
// https://support.google.com/google-ads/answer/13258081
function googlePhone(raw: string): string {
  const number = raw.trim().replace(/[\s().-]/g, "");
  // Australian landlines and mobiles, with or without the domestic trunk prefix.
  const au = /^(?:\+?61)?0?([23478]\d{8})$/.exec(number);
  if (au) return "+61" + au[1];
  // No guessing an area code for an eight-digit local number.
  return /^\+(?!61)[1-9]\d{10,14}$/.test(number) ? number : "";
}

function googleEmail(raw: string): string {
  const email = raw.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(email)) return "";
  const [local, domain] = email.split("@");
  if (domain !== "gmail.com" && domain !== "googlemail.com") return email;
  const name = local.replaceAll(".", "");
  return name ? name + "@" + domain : "";
}

async function digest(value: string): Promise<string | undefined> {
  if (!value) return;
  try {
    const buffer = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
    return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, "0")).join("");
  } catch {
    // If Web Crypto is unavailable, keep the ordinary conversion without this field.
    return;
  }
}

type Gtag = (...args: unknown[]) => void;

/** Scope Google's user_data to the existing synchronous conversion trigger, including when gtag is queued. */
export async function withGoogleQuoteData(answers: FormData | undefined, report: () => void): Promise<void> {
  const gtag = (window as { gtag?: Gtag }).gtag;
  if (!answers || typeof gtag !== "function") return report();
  const [phone, email] = await Promise.all([
    digest(googlePhone(String(answers.get("phone") ?? ""))),
    digest(googleEmail(String(answers.get("email") ?? ""))),
  ]);
  if (!phone && !email) return report();

  function setData(value: Record<string, string> | null) {
    try {
      gtag?.("set", "user_data", value);
    } catch {
      // An unavailable advertising tag must never turn a sent quote into an error.
    }
  }

  setData({
    ...(phone && { sha256_phone_number: phone }),
    ...(email && { sha256_email_address: email }),
  });
  try {
    report();
  } finally {
    setData(null);
  }
}
