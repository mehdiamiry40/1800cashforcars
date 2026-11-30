import type { Metadata } from "next";
import Link from "next/link";
import { RichText, ValuationNote } from "@/components/AreaPage";
import { CallUsAndTerms } from "@/components/Blocks";
import { ArrowIcon, PinIcon } from "@/components/icons";
import { PageShell } from "@/components/PageShell";
import type { CopyParagraph } from "@/lib/copy";
import { areaHref, areas, pageOpenGraph } from "@/lib/site";

export const metadata: Metadata = {
  title: "Areas We Cover in South East QLD",
  description:
    "We buy cars and offer free car removal across Brisbane, the Gold Coast, Logan, Ipswich, the Sunshine Coast and Tweed Heads. Find your area and suburbs.",
  alternates: { canonical: "/locations" },
  openGraph: pageOpenGraph("/locations"),
};

// Brisbane has no `local` copy (it has dedicated pages), so it gets its own blurb here.
const brisbaneIntro =
  "Our yard is in Rocklea, so we cover every part of Brisbane: northside, southside, the western suburbs and the bayside. Pickups are usually within a day or two.";

// The hub names a few suburbs for each area and leaves the full list to that area's own page. With every
// suburb printed here, the hub was outranking the Logan and Ipswich pages for their own searches.
const SUBURB_SAMPLE = 6;

// A sentence in an area's card that links to the area's page in the words people search for it. In
// Search Console for 21 to 27 November 2026 this hub took 28 impressions for "cash for cars logan" at
// position 11.7, while the Logan page, which owns that search, took 32 at position 40.8. The link sits
// inside a sentence so the hub sends that search on to the Logan page.
const cardNotes: Record<string, CopyParagraph> = {
  logan: {
    text: "For Logan prices and how a pickup works, see cash for cars Logan.",
    links: [{ phrase: "cash for cars Logan", href: "/locations/logan" }],
  },
};

// Pages that sit under an area without being its main page. Listed here so the hub links to them.
const morePages: Record<string, { href: string; label: string }[]> = {
  brisbane: [{ href: "/locations/toowong", label: "Car removal Toowong" }],
  "gold-coast": [{ href: "/car-wreckers-gold-coast", label: "Car wreckers Gold Coast" }],
};

export default function LocationsPage() {
  return (
    <PageShell
      title="Areas we cover"
      path="/locations"
      intro="Brisbane, the Gold Coast and South East Queensland. Free pickup everywhere we go."
    >
      <div className="prose-site mb-10 text-[18px] [&>p:first-child]:mt-0">
        <p>
          We buy cars, utes, vans, 4WDs and trucks in any condition and tow them away for free from our yard in Rocklea.
          Pick your area for the full list of suburbs we cover and anything local to know.
        </p>
        <ValuationNote path="/locations" className="" />
      </div>
      <ul className="grid gap-5">
        {areas.map((a) => (
          <li key={a.slug} className="border border-line bg-white p-5 sm:p-6">
            <h2 className="flex items-center gap-2 font-heading text-[24px] font-semibold leading-tight text-navy">
              <PinIcon aria-hidden="true" className="h-6 w-6 shrink-0 text-brand" />
              {a.name}, {a.state}
            </h2>
            <p className="mt-3">
              {a.local?.intro ?? brisbaneIntro}
              {cardNotes[a.slug] && (
                <>
                  {" "}
                  <RichText text={cardNotes[a.slug].text} links={cardNotes[a.slug].links} />
                </>
              )}
            </p>
            <p className="mt-3 text-[15px]">
              <span className="font-semibold">Suburbs include:</span> {a.suburbs.slice(0, SUBURB_SAMPLE).join(", ")}.
              {a.suburbs.length > SUBURB_SAMPLE || a.href ? ` The full list is on the ${a.name} ${a.href ? "pages" : "page"}:` : null}
            </p>
            <div className="mt-3 flex flex-wrap gap-x-6">
              {/* Brisbane's cash-for-cars page is the homepage; its removal page is the area link. */}
              {[
                ...(a.href
                  ? [{ href: "/", label: `Cash for cars ${a.name}` }, { href: areaHref(a), label: `Free car removal ${a.name}` }]
                  : [{ href: areaHref(a), label: `Cash for cars ${a.name}` }]),
                ...(morePages[a.slug] ?? []),
              ].map((l) => (
                <Link key={l.href} href={l.href} className="inline-flex min-h-11 items-center gap-2 font-semibold text-navy underline underline-offset-2">
                  {l.label}
                  <ArrowIcon aria-hidden="true" className="h-4 w-4" />
                </Link>
              ))}
            </div>
          </li>
        ))}
      </ul>
      <div className="mt-12">
        <CallUsAndTerms />
      </div>
    </PageShell>
  );
}
