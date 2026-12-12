"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { AD_SOURCE_FIELD, storedAdSource } from "@/lib/ad-source";
import { quoteLeadEventId } from "@/lib/openai-ads";
import { reportQuoteLead } from "@/lib/quote-conversion";
import { QUOTE_HONEYPOT_FIELD } from "@/lib/quote-spam";
import type { QuoteState } from "@/lib/quote-state";
import { quoteStepErrors, type QuoteStep } from "@/lib/quote-steps";
import { QUOTE_YEAR_MIN, quoteYearMax } from "@/lib/quote-year";
import { site } from "@/lib/site";
import { QuoteThanks } from "./QuoteThanks";
import { ArrowIcon, PhoneIcon } from "./icons";

// False in the server-rendered page and until this script is running, then true.
const neverChanges = () => () => {};
const useScriptRunning = () => useSyncExternalStore(neverChanges, () => true, () => false);

// One short form in two steps: the car, then how to reach you. The price field is outside both steps, so it
// shows the whole time. `defaults` pre-fills the car fields, e.g. from an AutoVal valuation.
//
// Which step shows is a checkbox in the form and two rules in globals.css, and until this script is running
// Next and Back are that checkbox's labels. So the steps work in the page as the server sends it, and the
// browser can still send the form itself. The script adds the check of each step and moves the cursor.
export function QuoteForm({
  variant = "full",
  defaults,
}: {
  variant?: "full" | "compact";
  defaults?: { make?: string; model?: string; year?: string; description?: string };
}) {
  const [state, setState] = useState<QuoteState>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const pathname = usePathname();
  // Until this script runs, the browser sends the form itself, so its own checks of the required
  // fields are left on. Once it runs, they are replaced by the messages below.
  const scriptRunning = useScriptRunning();

  // Spam check: how long the form was on screen before it was sent (a relative time, so clock differences
  // don't matter). The server asks for a resend when that is under ~2.5 seconds, which only bots manage.
  const mountedAt = useRef(0);
  useEffect(() => {
    mountedAt.current = performance.now();
  }, []);

  // A page can hold two forms (/scrap-car-prices-brisbane does), so every id starts with this.
  const uid = `quote-${useId().replace(/[^a-z0-9]/gi, "")}`;
  const formRef = useRef<HTMLFormElement>(null);
  // Unticked is the first step, ticked the second.
  const stepSwitch = useRef<HTMLInputElement>(null);

  // Shows one step and puts the cursor on its heading, or on the field `problem` when there is one to fix.
  function showStep(step: QuoteStep, problem?: string) {
    if (stepSwitch.current) stepSwitch.current.checked = step === 1;
    const target = problem ? formRef.current?.querySelector<HTMLElement>(`[name="${problem}"]`) : document.getElementById(`${uid}-step-${step + 1}`);
    target?.focus();
  }

  // Checks the given steps in order. The first one with a problem is shown, with its fields marked.
  function stepsPass(steps: QuoteStep[]): boolean {
    const form = formRef.current;
    if (!form) return false;
    const answers = new FormData(form);
    for (const step of steps) {
      const found = quoteStepErrors(step, (name) => String(answers.get(name) ?? ""));
      const first = Object.keys(found)[0];
      if (!first) continue;
      setErrors(found);
      showStep(step, first);
      return false;
    }
    setErrors({});
    return true;
  }

  function onNext() {
    if (stepsPass([0])) showStep(1);
  }

  // Back checks nothing and keeps what was typed.
  function onBack() {
    setErrors({});
    showStep(0);
  }

  const sending = useRef(false);
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    // Enter in a field of the first step opens the second. Nothing is sent until both steps pass.
    const onCarStep = !stepSwitch.current?.checked;
    if (!stepsPass(onCarStep ? [0] : [0, 1])) return;
    if (onCarStep) return showStep(1);
    if (sending.current) return;
    sending.current = true;
    setPending(true);
    const body = new FormData(form);
    if (mountedAt.current) body.set("e", String(Math.round(performance.now() - mountedAt.current)));
    // Which ad, search or site brought the visitor, noted when they arrived (AdSourceTracker).
    const source = storedAdSource();
    if (source) body.set(AD_SOURCE_FIELD, source);
    try {
      const res = await fetch("/api/quote", { method: "POST", body });
      const data = (await res.json().catch(() => null)) as QuoteState | null;
      if (!data || typeof data.ok !== "boolean" || typeof data.message !== "string") {
        setState({
          ok: false,
          message: `Sorry, something went wrong. Please call or text ${site.phoneDisplay} and we'll give you a price.`,
        });
        return;
      }
      setState({ ok: data.ok, message: data.message, lead: data.lead, ref: typeof data.ref === "string" ? data.ref : undefined });
      // Report once from the response with the original answers, even after the form unmounts.
      const ref = quoteLeadEventId(data);
      if (ref) void reportQuoteLead(ref, pathname, variant, body);
    } catch {
      setState({
        ok: false,
        message: `Sorry, something went wrong. Please call or text ${site.phoneDisplay} and we'll give you a price.`,
      });
    } finally {
      sending.current = false;
      setPending(false);
    }
  }

  if (state?.ok) {
    return <QuoteThanks>{state.ref ? <p className="mt-1">Your reference: {state.ref}</p> : null}</QuoteThanks>;
  }

  // Placeholders keep the form compact. Each label is screen-reader only until the field has a value, then it
  // floats onto the field's border (globals.css) so people can still see what they typed where.
  const input = "field";
  const errorId = (name: string) => `${uid}-error-${name}`;
  const marked = (name: string) => (errors[name] ? { "aria-invalid": true, "aria-describedby": errorId(name) } : undefined);

  return (
    <div className="grid gap-3">
    <form ref={formRef} action="/api/quote" method="POST" noValidate={scriptRunning} onSubmit={onSubmit} className="quote-form grid gap-3">
      {/* Honeypot. The data attributes tell 1Password, LastPass, Bitwarden and Dashlane to leave it empty. */}
      <input type="text" name={QUOTE_HONEYPOT_FIELD} tabIndex={-1} autoComplete="off" className="hidden" aria-hidden data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other" />
      <input type="hidden" name="page" value={pathname} />
      {/* Time on screen, filled in when the form is sent. Empty when JavaScript didn't run. */}
      <input type="hidden" name="e" defaultValue="" />
      {/* Which step shows (globals.css). It has no name, so it is not sent with the form. */}
      <input ref={stepSwitch} id={`${uid}-steps`} type="checkbox" className="quote-steps-switch" hidden tabIndex={-1} aria-hidden="true" />

      <fieldset className="quote-step quote-step-car" aria-labelledby={`${uid}-step-1`}>
        <StepHead step={0} id={`${uid}-step-1`} />
        <div className="quote-vehicle-row grid gap-3">
          <Field id={errorId("make")} error={errors.make}>
            <span className="field-float">Make</span>
            <input name="make" className={input} placeholder="Make" maxLength={80} required autoComplete="off" autoCapitalize="words" enterKeyHint="next" defaultValue={defaults?.make} {...marked("make")} />
          </Field>
          <Field id={errorId("model")} error={errors.model}>
            <span className="field-float">Model</span>
            <input name="model" className={input} placeholder="Model" maxLength={80} required autoComplete="off" autoCapitalize="words" enterKeyHint="next" defaultValue={defaults?.model} {...marked("model")} />
          </Field>
          <Field id={errorId("year")} error={errors.year}>
            <span className="field-float">Year</span>
            <input name="year" inputMode="numeric" className={input} placeholder="Year" required minLength={4} maxLength={4} pattern="[0-9]{4}" autoComplete="off" enterKeyHint="next" defaultValue={defaults?.year} title={`Enter a 4-digit year from ${QUOTE_YEAR_MIN} to ${quoteYearMax()}.`} {...marked("year")} />
          </Field>
        </div>
        <Field id={errorId("address")} error={errors.address}>
          <span className="field-float">Suburb</span>
          <input name="address" className={input} placeholder="Suburb" autoComplete="address-level2" autoCapitalize="words" enterKeyHint="next" maxLength={100} required {...marked("address")} />
        </Field>
        <Field id={errorId("description")} error={errors.description}>
          <span className="field-float">Car condition (optional)</span>
          <textarea
            name="description"
            rows={2}
            className={`${input} block resize-y`}
            placeholder="Condition (optional): does it run, any damage?"
            maxLength={1000}
            defaultValue={defaults?.description}
            {...marked("description")}
          />
        </Field>
      </fieldset>

      <fieldset className="quote-step quote-step-you" aria-labelledby={`${uid}-step-2`}>
        <StepHead step={1} id={`${uid}-step-2`} />
        <div className="quote-contact-row grid gap-3">
          <Field id={errorId("name")} error={errors.name}>
            <span className="field-float">Your name</span>
            <input name="name" className={input} placeholder="Your name" required autoComplete="name" autoCapitalize="words" enterKeyHint="next" {...marked("name")} />
          </Field>
          <Field id={errorId("phone")} error={errors.phone}>
            <span className="field-float">Mobile</span>
            <input name="phone" type="tel" inputMode="tel" className={input} placeholder="Mobile" required autoComplete="tel" enterKeyHint="next" pattern={"[0-9\\s\\(\\)\\+\\-]{8,}"} title="Enter a mobile number with at least 8 digits. Spaces are fine." {...marked("phone")} />
          </Field>
        </div>
        <Field id={errorId("email")} error={errors.email}>
          <span className="field-float">Email (optional)</span>
          <input name="email" type="email" inputMode="email" className={input} placeholder="Email (optional)" autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="next" {...marked("email")} />
        </Field>
      </fieldset>

      {/* The price is in neither step, so it shows on both. It is never folded away or put behind a toggle. */}
      <Field id={errorId("expected")} error={errors.expected}>
        <span className="field-float">Price (optional)</span>
        <span className="relative block">
          <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-navy" aria-hidden="true">$</span>
          <input name="expected" inputMode="decimal" className={`${input} pl-7`} placeholder="Price you're hoping for (optional)" maxLength={40} autoComplete="off" enterKeyHint="next" {...marked("expected")} />
        </span>
      </Field>
      {Object.keys(errors).length > 0 && (
        // Each message is already on screen under its own field, so the box shows one line. The list stays in
        // it for a screen reader, which reads the whole box out when it appears.
        <div role="alert" className="bg-red-50 px-3 py-2 text-[14px] font-semibold text-red-800">
          <p>Check the highlighted fields.</p>
          <ul className="sr-only">
            {Object.entries(errors).map(([name, message]) => (
              <li key={name}>{message}</li>
            ))}
          </ul>
        </div>
      )}
      {state && !state.ok && <p role="alert" className="bg-red-50 px-3 py-2 text-[14px] font-semibold text-red-800">{state.message}</p>}
      <div className="quote-actions quote-actions-car">
        <StepButton live={scriptRunning} switchId={`${uid}-steps`} onPress={onNext} className="btn-brand mt-1 w-full cursor-pointer">
          Next
          <ArrowIcon aria-hidden="true" className="h-4 w-4" />
        </StepButton>
      </div>
      <div className="quote-actions quote-actions-you">
        <button type="submit" disabled={pending} className="btn-brand mt-1 w-full disabled:opacity-60">
          {pending ? "Sending..." : "Get a free quote"}
          {!pending && <ArrowIcon aria-hidden="true" className="h-4 w-4" />}
        </button>
        {/* 44px tall for a thumb. */}
        <StepButton live={scriptRunning} switchId={`${uid}-steps`} onPress={onBack} className="inline-flex min-h-11 cursor-pointer items-center justify-self-center px-4 text-[16px] font-semibold text-navy underline">
          Back
        </StepButton>
      </div>
      <p className="text-[14px] text-body">
        Free, no obligation. Pickups across South East QLD and the Tweed.{" "}
        {/* 44px tall for a thumb. The negative margin keeps the line of text the height it was. */}
        <Link href="/privacy" className="-my-2.5 inline-flex min-h-11 items-center underline">Privacy</Link>
      </p>
    </form>
    <CallQuoteButton />
    </div>
  );
}

const STEP_TITLES = ["Car details", "Your details"] as const;

// The heading of a step: where it is in the form ("Step 1 of 2") and what it asks for. Not an h3: the quote
// card has one real heading, "Get a free quote (Instant)". The cursor is put here when the step opens.
function StepHead({ step, id }: { step: QuoteStep; id: string }) {
  return (
    <div id={id} role="heading" aria-level={3} tabIndex={-1} className="quote-step-head">
      <span className="quote-step-count">Step {step + 1} of 2</span> <span>{STEP_TITLES[step]}</span>
      <span className="quote-step-bar" aria-hidden="true">
        <span className="quote-step-bar-on" />
        <span className={step === 1 ? "quote-step-bar-on" : undefined} />
      </span>
    </div>
  );
}

// Next or Back. In the page as the server sends it, it is a label of the checkbox that switches step, which
// a browser acts on by itself. Once the script is running it is a button, which the keyboard can reach.
function StepButton({ live, switchId, onPress, className, children }: { live: boolean; switchId: string; onPress: () => void; className: string; children: ReactNode }) {
  return live ? (
    <button type="button" className={className} onClick={onPress}>
      {children}
    </button>
  ) : (
    <label htmlFor={switchId} className={className}>
      {children}
    </label>
  );
}

function Field({ id, error, children }: { id: string; error?: string; children: ReactNode }) {
  return (
    <label className="min-w-0">
      {children}
      {error ? (
        <span id={id} className="mt-1 block text-[14px] font-semibold text-red-800">
          {error}
        </span>
      ) : null}
    </label>
  );
}

// Owner requirement: the heading reads exactly "Get a free quote (Instant)" on every screen, and nothing
// else goes inside it. The turnaround line (site.quoteTurnaround) stays in the body copy, not beside it.
export function QuoteFormHeading({ className = "" }: { className?: string }) {
  return (
    <h2 className={className}>
      Get a free quote <span className="quote-instant">(Instant)</span>
    </h2>
  );
}

function CallQuoteButton() {
  return (
    <a href={site.phoneHref} className="btn-line quote-call">
      <PhoneIcon aria-hidden="true" className="h-5 w-5" />
      Call {site.phoneDisplay}
    </a>
  );
}

