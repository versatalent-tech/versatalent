import type { Metadata } from 'next';
import Link from 'next/link';
import { CreditCard, Gift, Nfc, Sparkles, Star } from 'lucide-react';
import { MainLayout } from '@/components/layout/MainLayout';
import { PageIntro } from '@/components/cinematic/PageIntro';
import { SectionHeading, pillClass } from '@/components/home/cinematic/SectionHeading';
import { MembershipForm } from '@/components/membership/MembershipForm';
import { getProgrammeSettings } from '@/lib/db/repositories/membership';
import { getFoundingOffer } from '@/lib/db/repositories/founding';
import { getReferralConfig } from '@/lib/db/repositories/referrals';
import { normaliseReferralCode } from '@/lib/referrals/types';
import { getActiveTierBenefits } from '@/lib/db/repositories/vip-tier-benefits';
import { getTierSettings } from '@/lib/services/vip-tiers';
import { pageMetadata } from "@/lib/seo";

export const dynamic = 'force-dynamic';

export const metadata: Metadata = pageMetadata({
  title: "VIP Membership | VersaTalent",
  description: "Join the VersaTalent VIP programme: a free NFC membership card, points at every event, and Silver, Gold and Black tier rewards.",
  path: "/membership",
});

// Each tier's card face: brushed silver, gold, and black with a gold edge
const TIERS = [
  { key: 'silver', name: 'Silver', style: 'from-zinc-200 via-zinc-400 to-zinc-300 text-black' },
  { key: 'gold', name: 'Gold', style: 'from-[#f3dc8a] via-[#D4AF37] to-[#a8862a] text-black' },
  { key: 'black', name: 'Black', style: 'from-zinc-800 via-black to-zinc-900 text-white ring-1 ring-inset ring-gold/50' },
] as const;

export default async function MembershipPage({ searchParams }: { searchParams: Promise<{ plan?: string; ref?: string }> }) {
  const [settings, tiers, benefits, offer, query, referrals] = await Promise.all([
    getProgrammeSettings(),
    getTierSettings(),
    getActiveTierBenefits(),
    getFoundingOffer(),
    searchParams,
    getReferralConfig(),
  ]);
  const onSale = offer.settings.founding_on_sale;
  const foundingPrice = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(offer.settings.founding_price_cents / 100);
  const fee = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(settings.card_delivery_fee_cents / 100);
  const threshold = { silver: 0, gold: tiers.thresholds.gold, black: tiers.thresholds.black };

  return (
    <MainLayout>
      <div className="bg-black text-white">
        <PageIntro
          label="VersaTalent VIP"
          title={
            <>
              Member<span className="text-gold">ship</span>
            </>
          }
          intro={
            <>
              <span className="mb-4 block font-display text-3xl tracking-wide text-white sm:text-4xl">
                Your card. Your points. <span className="text-gold">Your nights.</span>
              </span>
              Join free and get a VersaTalent NFC membership card posted to your door. Tap in at our events to collect points,
              move up through Silver, Gold and Black, and unlock member perks.
              {settings.signup_open && (
                <span className="mt-8 block">
                  <a href="#join" className={pillClass('solid')}>
                    Join now
                  </a>
                </span>
              )}
            </>
          }
        />

        {/* How it works */}
        <section aria-label="How it works" className="border-t border-white/10 py-20 md:py-28">
          <ol className="container mx-auto grid gap-10 px-4 md:grid-cols-3" data-reveal-group>
            {[
              { icon: CreditCard, title: 'Apply online', text: `Free membership. Just ${fee} to post your card to you.` },
              { icon: Nfc, title: 'Tap in at events', text: 'Staff scan your card at the door, and you collect points every time you come.' },
              { icon: Gift, title: 'Move up and save', text: 'Points lift you to Gold and Black for member discounts at our bars.' },
            ].map(({ icon: Icon, title, text }, i) => (
              <li key={title} className="border-t border-gold/40 pt-6">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-sm text-gold">{String(i + 1).padStart(2, '0')}</span>
                  <Icon className="h-6 w-6 text-gold" aria-hidden="true" />
                </div>
                <h2 className="mt-5 font-display text-4xl leading-none tracking-wide">{title}</h2>
                <p className="mt-4 text-white/60">{text}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* Tiers */}
        <section className="vt-grain border-t border-white/10 bg-charcoal py-20 md:py-28">
          <div className="container mx-auto px-4">
            <SectionHeading
              label="Silver · Gold · Black"
              title={
                <>
                  The <span className="text-gold">tiers</span>
                </>
              }
              aside="Everyone starts on Silver. Points you earn in your membership year move you up."
            />
            <div className="grid gap-6 md:grid-cols-3" data-reveal-group>
              {TIERS.map((tier) => {
                const discount = tiers.discounts[tier.key];
                const list = benefits.filter((b) => b.tier_name === tier.key);
                return (
                  <div key={tier.key} className="overflow-hidden rounded-sm border border-white/10 bg-black">
                    {/* The card face */}
                    <div className={`relative aspect-[1.586] bg-gradient-to-br p-6 ${tier.style}`}>
                      <p className="text-[10px] font-semibold uppercase tracking-[0.35em] opacity-70">VersaTalent VIP</p>
                      <p className="absolute bottom-5 left-6 font-display text-5xl leading-none tracking-wide">{tier.name}</p>
                      <p className="absolute bottom-6 right-6 text-xs font-semibold opacity-75">
                        {threshold[tier.key] === 0 ? 'From day one' : `${threshold[tier.key].toLocaleString('en-GB')} points in a year`}
                      </p>
                    </div>
                    <ul className="space-y-3 p-6 text-sm text-white/75">
                      {discount > 0 && (
                        <li className="flex gap-2">
                          <Star className="mt-0.5 h-4 w-4 flex-shrink-0 text-gold" />
                          {discount}% off eligible drinks and items at our events
                        </li>
                      )}
                      {tiers.multipliers[tier.key] > 1 && (
                        <li className="flex gap-2">
                          <Star className="mt-0.5 h-4 w-4 flex-shrink-0 text-gold" />
                          {tiers.multipliers[tier.key]}× points
                        </li>
                      )}
                      {list.map((b) => (
                        <li key={b.id} className="flex gap-2">
                          <Star className="mt-0.5 h-4 w-4 flex-shrink-0 text-gold" />
                          <span>
                            {b.title}
                            {b.description ? <span className="text-white/45"> · {b.description}</span> : null}
                          </span>
                        </li>
                      ))}
                      {discount === 0 && list.length === 0 && <li className="text-white/45">Collect points from your first event.</li>}
                    </ul>
                  </div>
                );
              })}
            </div>
            {!onSale && (
              <div className="mt-10 flex items-start gap-4 rounded-sm border border-gold/40 bg-black p-6" data-reveal>
                <Sparkles className="mt-0.5 h-6 w-6 flex-shrink-0 text-gold" />
                <div>
                  <p className="font-semibold">Coming soon: V•PRIVILEGE Founding Membership, {foundingPrice} a year</p>
                  <p className="mt-1 text-sm text-white/60">
                    Extra member benefits for our earliest supporters. Tick the box when you join to hear first. It&apos;s separate
                    from your tier, which you always earn through points.
                  </p>
                </div>
              </div>
            )}
          </div>
        </section>

        {onSale && (
          <section id="founding" className="scroll-mt-24 border-t border-white/10 py-20 md:py-28">
            <div className="container mx-auto px-4">
              <SectionHeading
                label="V•PRIVILEGE"
                title={
                  <>
                    Founding <span className="text-gold">Membership</span>
                  </>
                }
              />
              <p className="mb-3 max-w-2xl text-lg text-white/75" data-reveal>
                {foundingPrice} for 12 months, paid once. Nothing renews automatically: you choose whether to buy another
                year, and you can renew up to 30 days before it ends.
              </p>
              <p className="mb-10 max-w-2xl text-sm text-white/50" data-reveal>
                It&apos;s about access, not money off. It doesn&apos;t change your tier, points or bar discount, and if it lapses
                you keep your tier and points.
                {offer.places_left > 0
                  ? ` ${offer.places_left.toLocaleString('en-GB')} of ${offer.settings.founding_cap.toLocaleString('en-GB')} numbered places left.`
                  : ' All numbered places have been taken.'}
              </p>
              <ul className="grid gap-px overflow-hidden rounded-sm border border-white/10 bg-white/10 sm:grid-cols-2" data-reveal-group>
                {offer.benefits.map((b) => (
                  <li key={b.title} className="bg-black p-6">
                    <p className="flex items-center gap-2 font-semibold">
                      <Star className="h-4 w-4 flex-shrink-0 text-gold" />
                      {b.title}
                    </p>
                    {b.description && <p className="mt-2 text-sm text-white/60">{b.description}</p>}
                    {(b.limit_text || b.eligibility_text) && (
                      <p className="mt-2 text-xs text-white/40">{[b.limit_text, b.eligibility_text].filter(Boolean).join(' · ')}</p>
                    )}
                  </li>
                ))}
              </ul>
              <div className="mt-10 flex flex-wrap items-center gap-6">
                {settings.signup_open && offer.places_left > 0 && (
                  <a href="/membership?plan=founding#join" className={pillClass('solid')}>
                    Join as a Founding Member
                  </a>
                )}
                <p className="max-w-xl text-sm text-white/50">
                  Already a member? Buy it from your member pass (tap your card), or ask at the bar at our next event.{' '}
                  <Link href="/membership/terms#founding" className="text-gold underline">
                    Founding terms
                  </Link>
                </p>
              </div>
            </div>
          </section>
        )}

        <section id="join" className="scroll-mt-24 border-t border-white/10 py-20 md:py-28">
          <div className="container mx-auto max-w-3xl px-4">
            <p className="mb-5 text-xs font-semibold uppercase tracking-[0.3em] text-gold" data-reveal>
              Sign up
            </p>
            <h2 className="vt-glow mb-6 font-display text-5xl leading-[0.92] tracking-wide sm:text-6xl">
              Join the <span className="text-gold">programme</span>
            </h2>
            {settings.signup_open ? (
              <>
                <p className="mb-10 text-white/60">
                  Takes two minutes. Your card is posted within 7 to 14 working days of payment.
                </p>
                {/* The form keeps its light styling, on a white sheet */}
                <div className="rounded-sm bg-white p-6 text-foreground sm:p-10">
                  <MembershipForm
                    feeCents={settings.card_delivery_fee_cents}
                    founding={onSale ? { priceCents: offer.settings.founding_price_cents, soldOut: offer.places_left <= 0 } : null}
                    initialPlan={query.plan === 'founding' ? 'founding' : 'free'}
                    referralsOpen={referrals.open}
                    initialReferralCode={referrals.open ? normaliseReferralCode(query.ref).slice(0, 20) : ''}
                  />
                </div>
              </>
            ) : (
              <p className="rounded-sm border border-white/10 bg-charcoal p-6 text-white/75">
                Applications open soon. Follow us on Instagram or{' '}
                <Link href="/contact" className="text-gold underline">
                  get in touch
                </Link>{' '}
                to hear when they do.
              </p>
            )}
          </div>
        </section>
      </div>
    </MainLayout>
  );
}
