import { track } from "@vercel/analytics";
import { withGoogleQuoteData } from "@/lib/google-ads";
import { measureOpenAiLead } from "@/lib/openai-ads";

type Gtag = (...args: unknown[]) => void;

/**
 * Google Ads conversion for a tap on the phone number, as "AW-11027669589/<label>". Blank sends nothing.
 * To switch it on, create a conversion action in Google Ads (Goals > Conversions > New conversion action >
 * Website > "Phone number clicks" or a manual "Contact" action) and paste its `send_to` value here.
 */
export const GOOGLE_ADS_CALL_CONVERSION = "";

/** Tells Google Ads that a phone link was tapped. Does nothing until the conversion above is set. */
export function reportCallTap(sendTo: string = GOOGLE_ADS_CALL_CONVERSION): boolean {
  if (!sendTo) return false;
  const gtag = (window as { gtag?: Gtag }).gtag;
  if (!gtag) return false;
  gtag("event", "conversion", { send_to: sendTo });
  return true;
}

/**
 * Browser-side measurement for one accepted quote: Vercel Analytics, the Google Ads conversion and the
 * ChatGPT Ads lead. Call it only for a real lead. Honeypots, validation errors and rate limits are not leads.
 */
export async function reportQuoteLead(ref: string, page: string, form: string, answers?: FormData): Promise<void> {
  if (!ref) return;
  // A native post reaches the thank-you page with only the reference. Keep its ordinary
  // conversion without storing contact details in the URL, cookies or session storage.
  const google = withGoogleQuoteData(answers, () => {
    (window as { gtag?: Gtag }).gtag?.("event", "conversion", {
      send_to: "AW-11027669589/ZYZ_CMOYvYwdENXEs4op",
      transaction_id: ref,
    });
  }).catch(() => { /* Ignore a blocked Google tag. */ });
  try {
    track("quote_submitted", { page, form });
    measureOpenAiLead(ref);
  } catch {
    // Analytics errors must not replace the thank-you screen with a failed-send message.
  }
  await google;
}
