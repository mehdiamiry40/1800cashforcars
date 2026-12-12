import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { afterEach, test } from "node:test";
import { reportQuoteLead } from "../src/lib/quote-conversion";
import { withGoogleQuoteData } from "../src/lib/google-ads";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const holder = globalThis as unknown as { window?: { gtag?: (...args: unknown[]) => void } };
const calls: unknown[][] = [];

function sample(phone: string, email = "") {
  const data = new FormData();
  data.set("phone", phone);
  data.set("email", email);
  data.set("name", "Must stay out of the tag");
  data.set("description", "Must stay out of the tag");
  return data;
}

afterEach(() => {
  delete holder.window;
  calls.length = 0;
});

test("only normalised hashes surround the original conversion, once", async () => {
  holder.window = { gtag: (...args) => calls.push(args) };
  await withGoogleQuoteData(sample("0491 570 006", " A.B+car@GMAIL.com "), () => calls.push(["quote"]));
  assert.deepEqual(calls, [
    ["set", "user_data", { sha256_phone_number: sha("+61491570006"), sha256_email_address: sha("ab+car@gmail.com") }],
    ["quote"],
    ["set", "user_data", null],
  ]);
});

test("phone-only quotes work and a local number without an area code is never guessed", async () => {
  holder.window = { gtag: (...args) => calls.push(args) };
  await withGoogleQuoteData(sample("+61 (0)7 5550 1234"), () => calls.push(["one"]));
  await withGoogleQuoteData(sample("5550 1234", " A.B@Example.COM "), () => calls.push(["two"]));
  assert.deepEqual(calls, [
    ["set", "user_data", { sha256_phone_number: sha("+61755501234") }],
    ["one"],
    ["set", "user_data", null],
    ["set", "user_data", { sha256_email_address: sha("a.b@example.com") }],
    ["two"],
    ["set", "user_data", null],
  ]);
});

test("missing data or an unavailable tag still runs the original trigger once", async () => {
  const report = () => { calls.push(["quote"]); };
  holder.window = { gtag: (...args) => calls.push(args) };
  await withGoogleQuoteData(sample("5550 1234", "invalid"), report);
  await withGoogleQuoteData(undefined, report);
  holder.window = {};
  await withGoogleQuoteData(sample("0491570006"), report);
  holder.window = { gtag: () => { throw new Error("blocked"); } };
  await withGoogleQuoteData(sample("0491570006"), report);
  assert.deepEqual(calls, Array(4).fill(["quote"]));
});

test("the existing 1800 conversion keeps its label and has a quote reference for deduplication", async () => {
  holder.window = { gtag: (...args) => calls.push(args) };
  await reportQuoteLead("", "/", "full", sample("0491570006"));
  assert.deepEqual(calls, []);
  await reportQuoteLead("Q-ABC234", "/", "full", sample("0491570006"));
  await reportQuoteLead("Q-ABC235", "/quote/sent", "page");
  assert.deepEqual(calls, [
    ["set", "user_data", { sha256_phone_number: sha("+61491570006") }],
    ["event", "conversion", { send_to: "AW-11027669589/ZYZ_CMOYvYwdENXEs4op", transaction_id: "Q-ABC234" }],
    ["set", "user_data", null],
    ["event", "conversion", { send_to: "AW-11027669589/ZYZ_CMOYvYwdENXEs4op", transaction_id: "Q-ABC235" }],
  ]);
});
