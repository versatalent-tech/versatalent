import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { isFeatureEnabled } from "@/lib/db/repositories/platform-settings";
import { getCustomerBrief } from "@/lib/db/repositories/creative-briefs";
import { getCustomerSession } from "@/lib/auth/creative-customer-auth";
import { BRIEF_FIELDS, BRIEF_STATUS_LABELS } from "@/lib/creative/brief";
import { PageIntro, longDate, shortTime } from "@/components/creative/public/ui";
import { SignInToSee } from "@/components/creative/public/BookingActions";
import { BriefForm } from "@/components/creative/public/BriefForm";

export const metadata: Metadata = { title: "Creative brief", robots: { index: false } };
export const dynamic = "force-dynamic";

const LABEL = Object.fromEntries(BRIEF_FIELDS.map((f) => [f.key, f.label]));

export default async function BriefPage({ params }: { params: Promise<{ reference: string }> }) {
  if (!(await isFeatureEnabled("creative_booking"))) notFound();
  const [{ reference }, customer] = await Promise.all([params, getCustomerSession()]);
  if (!/^VTC-[A-Z0-9]{6}$/.test(reference)) notFound();
  if (!customer) {
    return (
      <>
        <PageIntro title="Creative brief" />
        <div className="mx-auto max-w-6xl px-5 pb-24 md:px-8">
          <SignInToSee />
        </div>
      </>
    );
  }
  const brief = await getCustomerBrief(customer.id, reference);
  if (!brief) notFound();

  return (
    <>
      <PageIntro title="Creative brief">
        Booking {brief.reference}. Tell us what you need so the team can plan your session.
      </PageIntro>
      <div className="mx-auto max-w-3xl space-y-8 px-5 pb-24 md:px-8">
        <p>
          <Link href={`/creative/bookings/${brief.reference}`} className="text-gold underline">
            Back to your booking
          </Link>
        </p>
        {!brief.available ? (
          <p role="status" className="border border-white/15 p-5">
            The brief opens once your session is reserved, and isn’t needed for a cancelled booking.
          </p>
        ) : (
          <>
            <section aria-label="Brief status" className="space-y-2 border border-white/15 p-5">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-gold">Status</p>
              <p className="font-creative-display text-3xl tracking-wide" data-testid="brief-status">
                {BRIEF_STATUS_LABELS[brief.status]}
              </p>
              <p className="text-sm text-gray-300">
                {brief.open
                  ? `Due by ${longDate(brief.dueAt)}, ${shortTime(brief.dueAt)}. You can change it until then${brief.status === "approved" ? "; changes go back to the team for approval" : ""}.`
                  : `The deadline (${longDate(brief.dueAt)}, ${shortTime(brief.dueAt)}) has passed, so it can’t be edited online.`}
                {brief.unlockedUntil && brief.open && new Date(brief.unlockedUntil) > new Date(brief.dueAt)
                  ? ` The team has reopened it until ${longDate(brief.unlockedUntil)}, ${shortTime(brief.unlockedUntil)}.`
                  : ""}
              </p>
              {brief.staffComment && brief.status === "changes_requested" && (
                <div role="status" className="mt-3 border-l-2 border-gold pl-4">
                  <p className="text-sm font-semibold">From the team</p>
                  <p className="whitespace-pre-line text-sm text-gray-200">{brief.staffComment}</p>
                </div>
              )}
              {brief.approved && brief.status !== "approved" && (
                <p className="text-sm text-gray-300">
                  The team works from version {brief.approved.version}, approved on {longDate(brief.approved.decidedAt!)}, until your changes are approved
                  {brief.changedSinceApproved.length ? ` (changed: ${brief.changedSinceApproved.map((k) => LABEL[k].toLowerCase()).join(", ")})` : ""}.
                </p>
              )}
            </section>
            <BriefForm brief={brief} />
            {brief.versions.length > 0 && (
              <section aria-labelledby="history-heading" className="space-y-3">
                <h2 id="history-heading" className="font-creative-display text-3xl tracking-wide">History</h2>
                <ul className="space-y-2 text-sm text-gray-300">
                  {brief.versions.map((v) => (
                    <li key={v.version}>
                      Version {v.version}, sent {longDate(v.submittedAt)}:{" "}
                      {v.decision === "approved" ? "approved" : v.decision === "changes_requested" ? "changes asked for" : "waiting for review"}
                      {v.decisionComment ? `: “${v.decisionComment}”` : ""}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
    </>
  );
}
