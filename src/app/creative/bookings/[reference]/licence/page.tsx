import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { isFeatureEnabled } from "@/lib/db/repositories/platform-settings";
import { getCustomerLicence, type Licence } from "@/lib/db/repositories/creative-licences";
import { BookingError } from "@/lib/db/repositories/creative-bookings";
import { getCustomerSession } from "@/lib/auth/creative-customer-auth";
import { PageIntro } from "@/components/creative/public/ui";
import { SignInToSee } from "@/components/creative/public/BookingActions";
import { PrintButton } from "@/components/creative/public/PrintButton";

export const metadata: Metadata = { title: "Your content licence", robots: { index: false } };
export const dynamic = "force-dynamic";

const longDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" });

/** The licence as a document to keep: print it, or save it as a PDF from the print dialog */
export default async function LicencePage({ params }: { params: Promise<{ reference: string }> }) {
  if (!(await isFeatureEnabled("creative_booking"))) notFound();
  const [{ reference }, customer] = await Promise.all([params, getCustomerSession()]);
  if (!/^VTC-[A-Z0-9]{6}$/.test(reference)) notFound();
  if (!customer) {
    return (
      <>
        <PageIntro title="Your content licence" />
        <div className="mx-auto max-w-6xl px-5 pb-24 md:px-8">
          <SignInToSee />
        </div>
      </>
    );
  }
  let l: Licence | null = null;
  try {
    l = await getCustomerLicence(customer.id, reference);
    if (!l) notFound();
  } catch (error) {
    if (!(error instanceof BookingError && error.code === "LICENCE_NOT_READY")) throw error;
  }

  return (
    <>
      {/* Only the document when printed */}
      <style>{`@media print { body * { visibility: hidden !important; } #licence-document, #licence-document * { visibility: visible !important; } #licence-document { position: absolute; left: 0; top: 0; width: 100%; border: 0 !important; } @page { margin: 18mm; } }`}</style>
      <div className="mx-auto max-w-3xl space-y-6 px-5 pb-24 pt-32 md:px-8">
        <p className="flex flex-wrap items-center justify-between gap-3">
          <Link href={`/creative/bookings/${reference}`} className="text-gold underline">
            Back to your booking
          </Link>
          {l && (
            <PrintButton className="border border-gold bg-gold px-5 py-2 text-sm font-semibold uppercase tracking-wider text-black hover:bg-transparent hover:text-gold">
              Print or save as PDF
            </PrintButton>
          )}
        </p>
        {!l ? (
          <p className="border border-white/15 p-5 text-gray-300">Your licence starts when your content is delivered.</p>
        ) : (
          <article id="licence-document" className="space-y-6 bg-white p-8 text-[15px] leading-relaxed text-gray-900 sm:p-10" data-testid="licence-document">
            <header className="border-b border-gray-300 pb-4">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-gray-500">VersaTalent Creative</p>
              <h1 className="mt-1 text-2xl font-semibold">Content usage licence</h1>
              <p className="mt-1 text-sm text-gray-600">Booking {l.reference}</p>
            </header>
            <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-[10rem_1fr]">
              <dt className="font-semibold">Licensor</dt>
              <dd>{l.licensor}</dd>
              <dt className="font-semibold">Licensee</dt>
              <dd>{l.licensee}</dd>
              <dt className="font-semibold">Content</dt>
              <dd>The photographs and videos delivered to the licensee under booking {l.reference}.</dd>
              <dt className="font-semibold">Period</dt>
              <dd>
                {longDay(l.startsOn)} to {longDay(l.endsOn)}
                {!l.active ? " (ended)" : ""}
              </dd>
              <dt className="font-semibold">Permitted use</dt>
              <dd>{l.coverage}</dd>
              {l.extensions.length > 0 && (
                <>
                  <dt className="font-semibold">Added to this licence</dt>
                  <dd>
                    <ul className="list-disc space-y-1 pl-5">
                      {l.extensions.map((x, i) => (
                        <li key={i}>
                          {x.text}
                          {x.endsOn ? `, until ${longDay(x.endsOn)}` : ""} (added {longDay(x.grantedOn)})
                        </li>
                      ))}
                    </ul>
                  </dd>
                </>
              )}
              <dt className="font-semibold">Not covered</dt>
              <dd>{l.exclusions}</dd>
            </dl>
            <p className="text-sm text-gray-600">
              This licence is granted under the booking terms you accepted. To use the content in other ways, or for longer, ask us from your booking page; any
              addition is confirmed in writing and shown here.
            </p>
            <footer className="border-t border-gray-300 pt-4 text-xs text-gray-500">
              {l.licensor} · Generated {longDay(new Date().toISOString().slice(0, 10))}
            </footer>
          </article>
        )}
      </div>
    </>
  );
}
