import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import QuotePage from "../src/app/quote/page";
import { QuoteForm, QuoteFormHeading } from "../src/components/QuoteForm";
import { cleanQuotePhone, quotePhoneError } from "../src/lib/quote-phone";
import { QUOTE_HONEYPOT_FIELD } from "../src/lib/quote-spam";
import { QUOTE_STEPS, quoteStepErrors } from "../src/lib/quote-steps";

// The owner's rules for the quote card. Each has been changed by an earlier edit and had to be put back.
const text = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&#x27;/g, "'");

// Outside a Next.js page there is no current path, so the hidden "page" field renders with a null value
// and React says so. That one message is expected here. Anything else is still printed.
function render(element: ReactElement): string {
  const report = console.error;
  console.error = (...args: unknown[]) => {
    if (!String(args[0]).includes("should not be null")) report(...args);
  };
  try {
    return renderToStaticMarkup(element);
  } finally {
    console.error = report;
  }
}

const heading = render(createElement(QuoteFormHeading, { className: "h-sub" }));
const form = render(createElement(QuoteForm));
const field = (name: string) => form.match(new RegExp(`<(?:input|textarea)[^>]*\\sname="${name}"[^>]*>`))?.[0] ?? "";
// The two steps as the server sends them, and what is left of the form with them taken out.
const STEP = /<fieldset[^>]*class="quote-step [^"]*"[^>]*>(.*?)<\/fieldset>/g;
const steps = [...form.matchAll(STEP)].map((m) => m[1]);
const outsideSteps = form.replace(STEP, "");

describe("quote card", () => {
  it("is headed exactly 'Get a free quote (Instant)', with nothing else in the heading", () => {
    assert.match(heading, /^<h2[^>]*>.*<\/h2>$/);
    assert.equal(text(heading), "Get a free quote (Instant)");
  });

  it("asks for make, model and year as three separate required fields", () => {
    for (const name of ["make", "model", "year"]) {
      assert.ok(field(name), `${name} field is missing`);
      assert.match(field(name), /\srequired(=""|\s|\/?>)/, `${name} is not required`);
    }
  });

  it("always has the price field, optional, with its exact placeholder", () => {
    const price = field("expected");
    assert.ok(price, "price field is missing");
    assert.equal(price.match(/placeholder="([^"]*)"/)?.[1].replace(/&#x27;/g, "'"), "Price you're hoping for (optional)");
    assert.doesNotMatch(price, /\srequired/);
    assert.doesNotMatch(field("email"), /\srequired/);
  });

  // Nothing folds the price away: no wrapper, no toggle, no rule for either. The two steps are the one thing
  // that hides fields, and the price is in neither of them.
  it("keeps the price on screen for both steps, with no fold or toggle around it", () => {
    assert.doesNotMatch(form, /quote-more|aria-expanded|<details|Add email/);
    assert.equal(steps.length, 2);
    for (const step of steps) assert.doesNotMatch(step, /name="expected"/, "the price is inside a step, so it is hidden with it");
    assert.match(outsideSteps, /name="expected"/);
    // The label around the price is not hidden, and neither is the field.
    const label = outsideSteps.match(/<label[^>]*>(?:(?!<\/label>).)*name="expected".*?<\/label>/)?.[0] ?? "";
    assert.ok(label, "the price field has no label around it");
    assert.doesNotMatch(label, /\shidden\b|class="[^"]*\bhidden\b|type="hidden"/);
    const css = readFileSync("src/app/globals.css", "utf8");
    assert.doesNotMatch(css, /quote-more/);
    assert.match(css, /\.quote-instant\s*\{/);
    // The step switch hides the two steps and their buttons, and nothing else.
    const hidden = [...css.matchAll(/([^{}]*)\{\s*display: none;\s*\}/g)].map((m) => m[1].trim()).filter((selector) => selector.includes("quote-steps-switch"));
    assert.deepEqual(hidden, [".quote-steps-switch:not(:checked) ~ :is(.quote-step-you, .quote-actions-you),\n.quote-steps-switch:checked ~ :is(.quote-step-car, .quote-actions-car)"]);
  });
});

// The form is asked in two steps: the car, then who to ring back.
describe("quote form steps", () => {
  const names = (html: string) => [...html.matchAll(/<(?:input|textarea)[^>]*\sname="([^"]+)"/g)].map((m) => m[1]);
  const answers = (values: Record<string, string>) => (name: string) => values[name] ?? "";
  const now = new Date("2026-11-30T00:00:00Z");

  it("asks for the car on step 1 and for who to ring back on step 2", () => {
    assert.deepEqual(names(steps[0]), ["make", "model", "year", "address", "description"]);
    assert.deepEqual(names(steps[1]), ["name", "phone", "email"]);
    assert.deepEqual(names(steps[0]), [...QUOTE_STEPS[0]]);
    assert.deepEqual(names(steps[1]), [...QUOTE_STEPS[1]]);
    // Nothing the form sent before is missing, and the spam trap, page and timing fields are still there.
    assert.deepEqual(names(form).sort(), ["address", "description", "e", "email", "expected", "make", "model", "name", "page", "phone", QUOTE_HONEYPOT_FIELD, "year"].sort());
  });

  it("opens on step 1: the switch that shows step 2 is not ticked", () => {
    const stepSwitch = form.match(/<input[^>]*class="quote-steps-switch"[^>]*>/)?.[0] ?? "";
    assert.ok(stepSwitch, "the step switch is missing");
    assert.doesNotMatch(stepSwitch, /\schecked|\sname=/);
    assert.ok(form.indexOf(stepSwitch) < form.indexOf("<fieldset"), "the switch must come before the steps it shows and hides");
  });

  it("heads each step with its place in the form, in something that is not an h1 to h6", () => {
    const heads = steps.map((step) => step.match(/^<div id="([^"]+)" role="heading" aria-level="3" tabindex="-1"[^>]*>(.*?)<\/div>/));
    assert.deepEqual(heads.map((head) => text(head?.[2] ?? "")), ["Step 1 of 2 Car details", "Step 2 of 2 Your details"]);
    assert.doesNotMatch(form, /<h[1-6]\b/);
    // Each step is a group named by its heading.
    for (const [i, head] of heads.entries()) assert.ok(form.includes(`aria-labelledby="${head?.[1]}"`), `step ${i + 1} is not named by its heading`);
  });

  it("has Next on step 1, and the send button and Back on step 2", () => {
    const actions = (name: string) => form.match(new RegExp(`<div class="quote-actions ${name}">(.*?)</div>`))?.[1] ?? "";
    assert.equal(text(actions("quote-actions-car")), "Next");
    assert.match(actions("quote-actions-you"), /<button type="submit"[^>]*>Get a free quote</);
    // Back is on the left, so it comes first for the keyboard too. It must not be the button Enter presses.
    assert.equal(text(actions("quote-actions-you")), "BackGet a free quote");
    assert.equal([...form.matchAll(/type="submit"/g)].length, 1);
  });

  // The label used to be the placeholder, so it went as soon as something was typed.
  it("shows a label on every field, whether or not anything is typed in it", () => {
    const labels = Object.fromEntries([...form.matchAll(/<label class="quote-field"><span class="quote-label">([^<]*(?:<span[^>]*>[^<]*<\/span>)?)<\/span>(?:(?!<\/label>).)*?\sname="([^"]+)"/g)].map((m) => [m[2], text(m[1])]));
    assert.deepEqual(labels, {
      make: "Make",
      model: "Model",
      year: "Year",
      address: "Suburb",
      description: "Condition (optional)",
      name: "Your name",
      phone: "Mobile",
      email: "Email (optional)",
      expected: "Your price",
    });
    const css = readFileSync("src/app/globals.css", "utf8");
    assert.doesNotMatch(css.match(/\.quote-label \{[^}]*\}/)?.[0] ?? "clip", /clip|hidden|position: absolute|display: none/);
  });

  // "Check the highlighted fields." was shown with no field highlighted.
  it("has a style that highlights a field with a problem", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    assert.match(css, /\.quote-field:has\(\[aria-invalid="true"\]\) \{[^}]*border-color:[^}]*background:/);
  });

  it("opens Privacy in a new tab, so what has been typed is kept", () => {
    assert.match(form, /<a (?=[^>]*href="\/privacy")(?=[^>]*target="_blank")[^>]*>Privacy<span class="sr-only"> \(opens in a new tab\)<\/span><\/a>/);
  });

  it("gives two forms on one page different ids", () => {
    const ids = (html: string) => [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    const both = ids(render(createElement("div", null, createElement(QuoteForm), createElement(QuoteForm))));
    assert.ok(ids(form).length >= 3, "the form has lost its ids");
    assert.equal(both.length, ids(form).length * 2);
    assert.equal(new Set(both).size, both.length);
  });

  it("stops an empty step 1 with a message for each required car field", () => {
    assert.deepEqual(quoteStepErrors(0, answers({}), now), {
      make: "Enter the make.",
      model: "Enter the model.",
      year: "Enter a 4-digit year.",
      address: "Enter the suburb where the car is.",
    });
    assert.deepEqual(quoteStepErrors(0, answers({ make: " ", model: "Corolla", year: "1900", address: "Logan" }), now), {
      make: "Enter the make.",
      year: "Enter a year from 1950 to 2027.",
    });
  });

  it("lets step 1 through with the car filled in, whatever step 2 holds", () => {
    assert.deepEqual(quoteStepErrors(0, answers({ make: "Toyota", model: "Corolla", year: "2012", address: "Logan" }), now), {});
  });

  it("checks name, mobile and email on step 2, and leaves the email optional", () => {
    assert.deepEqual(quoteStepErrors(1, answers({}), now), {
      name: "Enter your name.",
      phone: "Enter a mobile number with at least 8 digits. Spaces are fine.",
    });
    assert.deepEqual(quoteStepErrors(1, answers({ name: "Sam", phone: "0400 000 000", email: "sam@" }), now), {
      email: "Enter a valid email address, or leave it blank.",
    });
    assert.deepEqual(quoteStepErrors(1, answers({ name: "Sam", phone: "0400 000 000" }), now), {});
  });

  it("accepts the ways people write a phone number", () => {
    for (const phone of ["0423514111", "0423 514 111", "0423.514.111", "0423-514-111", "+61 423 514 111", "+61 (0)423 514 111", "61423514111", "423 514 111", "(07) 3277 1234", "3277 1234", "6141 2345", "+64 21 123 4567", "0423 514 111 0412 345 678", "\u202a0423\u2011514\u2011111\u202c"]) {
      assert.equal(quotePhoneError(phone), null, `${phone} was refused`);
    }
    assert.equal(cleanQuotePhone(" \u202a0423\u2011514\u2011111\u202c "), "0423-514-111");
  });

  it("refuses a number nobody could ring back", () => {
    for (const phone of ["", "--------", "((((((((", "0423 514", "call me on 0423514111"]) assert.match(quotePhoneError(phone) ?? "", /at least 8 digits/, `${phone} was accepted`);
    for (const phone of ["042351411", "0423 514 1111", "+61 423 514 11", "+61 0423 514 11"]) assert.match(quotePhoneError(phone) ?? "", /should have 10 digits/, `${phone} was accepted`);
  });

  it("pre-fills the car on step 1 from an AutoVal valuation", () => {
    const filled = render(createElement(QuoteForm, { variant: "compact", defaults: { make: "Toyota", model: "Corolla", year: "2012", description: "Runs, no damage" } }));
    const car = filled.match(/<fieldset[^>]*>(.*?)<\/fieldset>/)?.[1] ?? "";
    for (const value of ["Toyota", "Corolla", "2012"]) assert.match(car, new RegExp(`value="${value}"`));
    assert.match(car, /<textarea[^>]*>Runs, no damage<\/textarea>/);
  });
});

// /quote is where every "Get a quote" button goes on a page with no form of its own. Its box was headed
// "Tell us about your vehicle" for two audits, because the test above only looked at the heading component.
describe("/quote page", () => {
  const source = readFileSync("src/app/quote/page.tsx", "utf8");
  const page = render(createElement(QuotePage));
  // The quote box runs from its data-quote attribute to the end of the form inside it.
  const box = page.slice(page.indexOf("data-quote"), page.indexOf("</form>"));

  it("heads its quote form with the shared heading, not one written on the page", () => {
    assert.match(source, /<QuoteFormHeading\b/);
    assert.doesNotMatch(source, /Tell us about your vehicle/);
    assert.doesNotMatch(source, /<h2\b/, "the page writes its own h2. The form heading comes from QuoteFormHeading");
  });

  it("shows exactly 'Get a free quote (Instant)' as the first thing in the quote box", () => {
    assert.ok(box.includes("<form"), "the quote box and its form were not found in the page");
    const headings = [...box.matchAll(/<h([1-6])[^>]*>(.*?)<\/h\1>/g)].map((m) => text(m[2]));
    assert.deepEqual(headings, ["Get a free quote (Instant)"]);
    assert.ok(box.indexOf("<h2") < box.indexOf("<form"), "the heading is not above the form");
    assert.doesNotMatch(text(page), /Tell us about your vehicle/);
  });

  it("keeps one h1, and it is not the form heading", () => {
    const h1 = [...page.matchAll(/<h1[^>]*>(.*?)<\/h1>/g)].map((m) => text(m[1]));
    assert.deepEqual(h1, ["Let’s talk about your car."]);
  });
});
