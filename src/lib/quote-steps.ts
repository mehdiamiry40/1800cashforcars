import { quoteEmailError } from "./quote-email";
import { quoteYearError } from "./quote-year";

// The quote form is asked in two steps: the car, then who to ring back. The price field (`expected`) is on
// neither. It sits outside both steps, so it shows the whole time.
export const QUOTE_STEPS = [
  ["make", "model", "year", "address", "description"],
  ["name", "phone", "email"],
] as const;
export type QuoteStep = 0 | 1;

const REQUIRED: Record<string, string> = {
  make: "Enter the make.",
  model: "Enter the model.",
  address: "Enter the suburb where the car is.",
  name: "Enter your name.",
};
const PHONE_ERROR = "Enter a mobile number with at least 8 digits. Spaces are fine.";

// What is wrong with one step's answers, by field name, in the order the fields are on screen. These are
// the rules /api/quote applies when the form arrives (leadProblem in quote.ts).
export function quoteStepErrors(step: QuoteStep, answer: (name: string) => string, now = new Date()): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const name of QUOTE_STEPS[step]) {
    const value = answer(name).trim();
    let error: string | null = null;
    if (name === "year") error = quoteYearError(value, now);
    else if (name === "email") error = quoteEmailError(value);
    else if (name === "phone") error = /^[\d\s()+-]{8,}$/.test(value) ? null : PHONE_ERROR;
    else if (name in REQUIRED && !value) error = REQUIRED[name];
    if (error) errors[name] = error;
  }
  return errors;
}
