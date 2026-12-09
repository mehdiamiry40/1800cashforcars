import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CopySections, RichText } from "@/components/AreaPage";
import { CallUsAndTerms, ContentBlocks, Faq, RelatedLinks } from "@/components/Blocks";
import { ServiceGrid } from "@/components/HomeSections";
import { JsonLd, ServiceLd } from "@/components/JsonLd";
import { heroLinkClass, PageShell } from "@/components/PageShell";
import type { RooProps } from "@/components/Roo";
import { pages } from "@/lib/content";
import { areas, pageOpenGraph } from "@/lib/site";

export const dynamicParams = false;

const poses: Record<string, RooProps> = {
  "cash-for-cars": { hand: "cash" },
  "car-removals": { pouchCar: true, hop: true },
  services: { hand: "cash", pouchCar: true },
  "truck-removal": { hand: "phone" },
  "scrap-car-removal": { pouchCar: true },
  "car-wreckers": { hand: "cash" },
  "car-disposal": { pouchCar: true, hop: true },
};

function PriceGuideLink({ slug }: { slug: string }) {
  const linkClass = "font-semibold text-navy underline underline-offset-4";
  if (slug === "scrap-car-removal") {
    return (
      <p className="mt-8 text-[18px]">
        If usable parts may be worth more than the metal, see{" "}
        <Link href="/car-wreckers" className={linkClass}>
          car wreckers
        </Link>
        . A car with no keys or no wheels is covered on{" "}
        <Link href="/car-removal-no-keys-no-wheels" className={linkClass}>
          car removal with no keys or no wheels
        </Link>
        .
      </p>
    );
  }
  if (slug === "car-wreckers") {
    return (
      <p className="mt-8 text-[18px]">
        <Link href="/scrap-car-prices-brisbane" className={linkClass}>
          See our price guide
        </Link>{" "}
        for what scrap, damaged and non-running cars are typically worth. The metal floor, and what happens to the shell, is on{" "}
        <Link href="/scrap-car-removal" className={linkClass}>
          scrap car removal
        </Link>
        .
      </p>
    );
  }
  if (slug === "car-disposal") {
    return (
      <p className="mt-8 text-[18px]">
        A car at the end of its life is priced on{" "}
        <Link href="/scrap-car-removal" className={linkClass}>
          scrap car removal
        </Link>
        . A damaged car whose parts may be worth more than the metal is on{" "}
        <Link href="/car-wreckers" className={linkClass}>
          car wreckers
        </Link>
        .
      </p>
    );
  }
  if (slug === "cash-for-cars") {
    return (
      <p className="mt-8 text-[18px]">
        Selling a scrap or non-running car? Read the{" "}
        <Link href="/scrap-car-prices-brisbane" className={linkClass}>
          Brisbane scrap car prices
        </Link>{" "}
        we use as a guide.
      </p>
    );
  }
  return null;
}

export function generateStaticParams() {
  return pages.map((p) => ({ page: p.slug }));
}

export async function generateMetadata({
  params,
}: PageProps<"/[page]">): Promise<Metadata> {
  const { page } = await params;
  const p = pages.find((x) => x.slug === page);
  if (!p) return {};
  return {
    title: p.metaTitle,
    description: p.description,
    alternates: { canonical: `/${p.slug}` },
    openGraph: pageOpenGraph(`/${p.slug}`),
  };
}

export default async function ContentPageRoute({
  params,
}: PageProps<"/[page]">) {
  const { page } = await params;
  const p = pages.find((x) => x.slug === page);
  if (!p) notFound();
  // The H1 can be a full phrase. The breadcrumb, schema and FAQ heading keep the short name.
  const name = p.label ?? p.title;
  // The first service page to get the quote card in the first desktop screen, as the location pages have it.
  // The other service pages keep the standard layout until this one has been measured.
  const cardFirst = p.slug === "cash-for-cars";

  return (
    <PageShell
      title={p.title}
      crumb={name}
      path={`/${p.slug}`}
      intro={p.intro ?? p.description}
      introNote={
        // The standard hero is navy, so its links are white. The card-first hero is white.
        p.introNote && <RichText text={p.introNote.text} links={p.introNote.links} linkClassName={cardFirst ? undefined : heroLinkClass} />
      }
      roo={poses[p.slug]}
      forms={p.slug !== "services"}
      cardFirst={cardFirst}
    >
      {p.slug !== "services" && (
        <ServiceLd
          name={name}
          serviceType={name}
          description={p.description}
          path={`/${p.slug}`}
          areaServed={areas.map((a) => `${a.name}, ${a.state}`)}
          offer={p.schemaOffer}
        />
      )}
      {p.slug === "services" && (
        <div className="mb-16">
          <ServiceGrid heading="h2" />
        </div>
      )}
      {p.sections?.length ? <CopySections sections={p.sections} /> : <ContentBlocks blocks={p.blocks} />}
      <PriceGuideLink slug={p.slug} />
      {p.faqs && (
        <div className="mt-12">
          <JsonLd
            data={{
              "@context": "https://schema.org",
              "@type": "FAQPage",
              mainEntity: p.faqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
            }}
          />
          <h2 className="h-content">{name} FAQs</h2>
          <div className="mt-6">
            <Faq bare items={p.faqs} />
          </div>
        </div>
      )}
      <RelatedLinks current={`/${p.slug}`} labels={p.relatedLabels} />
      <div className="mt-12">
        <CallUsAndTerms />
      </div>
    </PageShell>
  );
}
