"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { AD_SOURCE_FIELD, storedAdSource } from "@/lib/ad-source";
import { quoteLeadEventId } from "@/lib/openai-ads";
import { reportQuoteLead } from "@/lib/quote-conversion";
import { cleanQuotePhone } from "@/lib/quote-phone";
import { QUOTE_HONEYPOT_FIELD } from "@/lib/quote-spam";
import type { QuoteState } from "@/lib/quote-state";
import { QUOTE_STEPS, quoteStepErrors, type QuoteStep } from "@/lib/quote-steps";
import { QUOTE_YEAR_MIN, quoteYearMax } from "@/lib/quote-year";
import { site } from "@/lib/site";
import { QuoteThanks } from "./QuoteThanks";
import { ArrowIcon, CarIcon, PhoneIcon } from "./icons";

// How long to wait for an answer before asking the visitor to press the button again. The server's slowest
// good answer (a save, then an email that needs its one retry) takes a few seconds.
const SEND_TIMEOUT_MS = 30_000;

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
  // The car as typed, shown on the second step.
  const [car, setCar] = useState("");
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

  const fieldNamed = (name: string) => formRef.current?.querySelector<HTMLElement>(`[name="${name}"]`);

  // Shows one step and puts the cursor in the field `problem` when there is one to fix. Otherwise it goes in
  // the step's first field, or on its heading on a phone, where a field would pop the keyboard over the form.
  function showStep(step: QuoteStep, problem?: string) {
    if (stepSwitch.current) stepSwitch.current.checked = step === 1;
    if (problem) return fieldNamed(problem)?.focus();
    const head = document.getElementById(`${uid}-step-${step + 1}`);
    head?.scrollIntoView({ block: "nearest" });
    (matchMedia("(pointer: fine)").matches ? fieldNamed(QUOTE_STEPS[step][0]) : head)?.focus({ preventScroll: true });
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
    if (!stepsPass([0]) || !formRef.current) return;
    const answers = new FormData(formRef.current);
    const typed = (name: string) => String(answers.get(name) ?? "").trim();
    setCar(`${typed("year")} ${typed("make")} ${typed("model")}, ${typed("address")}`);
    showStep(1);
  }

  // Back checks nothing and keeps what was typed.
  function onBack() {
    setErrors({});
    setState(null);
    showStep(0);
  }

  // A message goes as soon as what it asked for is fixed, not at the next press of the button.
  function onInput(event: FormEvent<HTMLFormElement>) {
    if (state) setState(null);
    const { name } = event.target as HTMLInputElement;
    if (!errors[name]) return;
    const answers = new FormData(event.currentTarget);
    const step = (QUOTE_STEPS[0] as readonly string[]).includes(name) ? 0 : 1;
    const message = quoteStepErrors(step, (key) => String(answers.get(key) ?? ""))[name];
    const rest = { ...errors };
    delete rest[name];
    setErrors(message ? { ...errors, [name]: message } : rest);
  }

  // The phone keyboard's key says "next" in every field but the last, so it goes to the next field there.
  // Without this it submits, which marks every field the visitor has not reached yet as a mistake.
  function onKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    if (event.key !== "Enter" || event.nativeEvent.isComposing || !(event.target instanceof HTMLInputElement)) return;
    if (!matchMedia("(pointer: coarse)").matches) return;
    const fields = [...event.currentTarget.querySelectorAll<HTMLElement>(".field")].filter((el) => el.offsetParent !== null);
    const next = fields[fields.indexOf(event.target) + 1];
    if (!next) return;
    event.preventDefault();
    next.focus();
  }

  // The form is swapped for the thank-you, which would leave the cursor nowhere and could leave the message
  // off screen.
  const thanksRef = useRef<HTMLDivElement>(null);
  const sent = state?.ok === true;
  useEffect(() => {
    if (sent) thanksRef.current?.focus();
  }, [sent]);

  const sending = useRef(false);
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    // Enter in a field of the first step opens the second. Nothing is sent until both steps pass.
    if (!stepSwitch.current?.checked) return onNext();
    if (!stepsPass([0, 1]) || sending.current) return;
    sending.current = true;
    setPending(true);
    setState(null);
    const body = new FormData(form);
    body.set("phone", cleanQuotePhone(String(body.get("phone") ?? "")));
    if (mountedAt.current) body.set("e", String(Math.round(performance.now() - mountedAt.current)));
    // Which ad, search or site brought the visitor, noted when they arrived (AdSourceTracker).
    const source = storedAdSource();
    if (source) body.set(AD_SOURCE_FIELD, source);
    try {
      const res = await fetch("/api/quote", { method: "POST", body, signal: AbortSignal.timeout(SEND_TIMEOUT_MS) });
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
      // No answer: the connection dropped or timed out. What was typed is still in the form.
      setState({ ok: false, message: `Sorry, that didn't go through. Please press the button again, or call or text ${site.phoneDisplay}.` });
    } finally {
      sending.current = false;
      setPending(false);
    }
  }

  if (state?.ok) {
    return (
      <div ref={thanksRef} tabIndex={-1} className="outline-none">
        <QuoteThanks>{state.ref ? <p className="mt-1">Your reference: {state.ref}</p> : null}</QuoteThanks>
      </div>
    );
  }

  const errorId = (name: string) => `${uid}-error-${name}`;
  const marked = (name: string) => (errors[name] ? { "aria-invalid": true, "aria-describedby": errorId(name) } : undefined);

  return (
    <div className="grid gap-3">
      <form ref={formRef} action="/api/quote" method="POST" noValidate={scriptRunning} onSubmit={onSubmit} onInput={onInput} onKeyDown={onKeyDown} className="quote-form">
        {/* Honeypot. The data attributes tell 1Password, LastPass, Bitwarden and Dashlane to leave it empty. */}
        <input type="text" name={QUOTE_HONEYPOT_FIELD} tabIndex={-1} autoComplete="off" className="hidden" aria-hidden data-1p-ignore data-lpignore="true" data-bwignore data-form-type="other" />
        <input type="hidden" name="page" value={pathname} />
        {/* Time on screen, filled in when the form is sent. Empty when JavaScript didn't run. */}
        <input type="hidden" name="e" defaultValue="" />
        {/* Which step shows (globals.css). It has no name, so it is not sent with the form. */}
        <input ref={stepSwitch} id={`${uid}-steps`} type="checkbox" className="quote-steps-switch" hidden tabIndex={-1} aria-hidden="true" />

        <fieldset className="quote-step quote-step-car" aria-labelledby={`${uid}-step-1`}>
          <StepHead step={0} id={`${uid}-step-1`} />
          <div className="quote-vehicle-row">
            <Field label="Make" id={errorId("make")} error={errors.make}>
              <input name="make" className="field" placeholder="e.g. Toyota" maxLength={80} required autoComplete="off" autoCapitalize="words" autoCorrect="off" spellCheck={false} enterKeyHint="next" defaultValue={defaults?.make} {...marked("make")} />
            </Field>
            <Field label="Model" id={errorId("model")} error={errors.model}>
              <input name="model" className="field" placeholder="e.g. Corolla" maxLength={80} required autoComplete="off" autoCapitalize="words" autoCorrect="off" spellCheck={false} enterKeyHint="next" defaultValue={defaults?.model} {...marked("model")} />
            </Field>
            <Field label="Year" id={errorId("year")} error={errors.year}>
              <input name="year" inputMode="numeric" className="field" placeholder="e.g. 2012" required minLength={4} maxLength={4} pattern="[0-9]{4}" autoComplete="off" enterKeyHint="next" defaultValue={defaults?.year} title={`Enter a 4-digit year from ${QUOTE_YEAR_MIN} to ${quoteYearMax()}.`} {...marked("year")} />
            </Field>
            <Field label="Suburb" id={errorId("address")} error={errors.address}>
              <input name="address" className="field" placeholder="e.g. Logan" autoComplete="address-level2" autoCapitalize="words" autoCorrect="off" spellCheck={false} enterKeyHint="next" maxLength={100} required {...marked("address")} />
            </Field>
          </div>
          <Field label="Condition" optional id={errorId("description")} error={errors.description}>
            {/* One line until there is more to show (globals.css grows it). */}
            <textarea name="description" rows={defaults?.description ? 3 : 1} className="field" placeholder="Does it run? Any damage?" maxLength={1000} defaultValue={defaults?.description} {...marked("description")} />
          </Field>
        </fieldset>

        <fieldset className="quote-step quote-step-you" aria-labelledby={`${uid}-step-2`}>
          <StepHead step={1} id={`${uid}-step-2`} />
          {car && (
            <p className="quote-car">
              <CarIcon aria-hidden="true" className="h-5 w-5 shrink-0 text-logo" />
              <span className="min-w-0">{car}</span>
            </p>
          )}
          <div className="quote-contact-row">
            <Field label="Your name" id={errorId("name")} error={errors.name}>
              <input name="name" className="field" placeholder="e.g. Sam" maxLength={100} required autoComplete="name" autoCapitalize="words" autoCorrect="off" spellCheck={false} enterKeyHint="next" {...marked("name")} />
            </Field>
            <Field label="Mobile" id={errorId("phone")} error={errors.phone}>
              <input name="phone" type="tel" inputMode="tel" className="field" placeholder="04xx xxx xxx" required autoComplete="tel" enterKeyHint="next" pattern={"[0-9\\s\\(\\)\\+\\.\\-]{8,}"} title="Enter a mobile number with at least 8 digits. Spaces are fine." {...marked("phone")} />
            </Field>
          </div>
          <Field label="Email" optional id={errorId("email")} error={errors.email}>
            <input name="email" type="email" inputMode="email" className="field" placeholder="you@example.com" maxLength={254} autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="next" {...marked("email")} />
          </Field>
        </fieldset>

        {/* The price is in neither step, so it shows on both. It is never folded away or put behind a toggle.
            Its placeholder is the owner's wording, and says it is optional. */}
        <Field label="Your price" id={errorId("expected")} error={errors.expected}>
          <span className="flex items-center gap-1.5 leading-6">
            <span aria-hidden="true">$</span>
            <input name="expected" inputMode="decimal" className="field" placeholder="Price you're hoping for (optional)" maxLength={40} autoComplete="off" enterKeyHint="go" {...marked("expected")} />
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
          <StepButton live={scriptRunning} switchId={`${uid}-steps`} onPress={onNext} className="btn-brand w-full cursor-pointer">
            Next
            <ArrowIcon aria-hidden="true" className="h-4 w-4" />
          </StepButton>
        </div>
        <div className="quote-actions quote-actions-you">
          <StepButton live={scriptRunning} switchId={`${uid}-steps`} onPress={onBack} className="btn-line quote-back cursor-pointer">
            Back
          </StepButton>
          <button type="submit" disabled={pending} className="btn-brand w-full disabled:opacity-60">
            {pending ? "Sending..." : "Get a free quote"}
            {!pending && <ArrowIcon aria-hidden="true" className="h-4 w-4 shrink-0" />}
          </button>
        </div>
        <p className="text-[14px] leading-snug text-body">
          Free, no obligation. Pickups across South East QLD and the Tweed.{" "}
          {/* 44px tall for a thumb. The negative margin keeps the line of text the height it was. A new tab,
              because leaving this page would lose what has been typed. */}
          <Link href="/privacy" target="_blank" rel="noopener" className="-my-3 inline-flex min-h-11 items-center underline">Privacy<span className="sr-only"> (opens in a new tab)</span></Link>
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
      <span className="quote-step-count">Step {step + 1} of 2</span> <span className="quote-step-title">{STEP_TITLES[step]}</span>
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

// The label sits inside the box, above what is typed, so it never disappears and a tap anywhere on the box
// lands in the field. The message is outside the label, so it is not read out as part of the field's name.
function Field({ label, optional, id, error, children }: { label: string; optional?: boolean; id: string; error?: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <label className="quote-field">
        <span className="quote-label">
          {label}
          {optional && <span className="font-normal"> (optional)</span>}
        </span>
        {children}
      </label>
      {error ? (
        <p id={id} className="mt-1 text-[14px] font-semibold leading-snug text-red-800">
          {error}
        </p>
      ) : null}
    </div>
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

