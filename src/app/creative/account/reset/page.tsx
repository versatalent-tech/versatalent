import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { isFeatureEnabled } from "@/lib/db/repositories/platform-settings";
import { peekCustomerResetLink } from "@/lib/db/repositories/creative-customers";
import { PageIntro } from "@/components/creative/public/ui";
import { ResetPasswordForm } from "@/components/creative/public/AccountForms";

export const metadata: Metadata = { title: "Set a new password", robots: { index: false } };

export default async function ResetPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  if (!(await isFeatureEnabled("creative_booking"))) notFound();
  const { token } = await searchParams;
  const valid = typeof token === "string" && /^[A-Za-z0-9_-]{20,100}$/.test(token) ? await peekCustomerResetLink(token) : null;
  return (
    <>
      <PageIntro title="Set a new password" />
      <div className="mx-auto max-w-6xl px-5 pb-24 md:px-8">
        {valid && token ? (
          <ResetPasswordForm token={token} name={valid.name} />
        ) : (
          <p className="max-w-xl text-gray-300">
            This link has expired or has already been used. <Link href="/creative#contact" className="text-gold underline">Contact us</Link> for a new one.
          </p>
        )}
      </div>
    </>
  );
}
