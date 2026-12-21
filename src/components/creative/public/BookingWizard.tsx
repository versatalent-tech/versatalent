"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { Check, Loader2 } from "lucide-react";
import type { BookableDay, BookingOptions } from "@/lib/db/repositories/creative-bookings";
import { effectiveDepositBp, priceBooking } from "@/lib/creative/booking-pricing";
import { partnerPrice } from "@/lib/creative/partnerships";
import { gbp, longDate, shortTime, METHOD_NAMES } from "./ui";
import { buttonClass, FormError, inputClass, SignInOrRegister } from "./AccountForms";

/**
 * The guided booking form (Spec A §10): package, how you take part, date and
 * session, models, your collection, extras, review, account, payment. The
 * summary stays on screen. Prices shown here are a preview: the server
 * prices the booking again from the catalogue.
 */

type Method = "in_person" | "remote";
type StepKey = "package" | "method" | "date" | "models" | "details" | "addons" | "review" | "account";

const STEP_LABELS: Record<StepKey, string> = {
  package: "Package",
  method: "How you take part",
  date: "Date and session",
  models: "Models",
  details: "Your collection",
  addons: "Extras",
  review: "Review",
  account: "Your account",
};

interface Details {
  brand: string;
  website: string;
  socials: string;
  product_category: string;
  outfits: string;
  sizes: string;
  measurements: string;
  aesthetic: string;
  audience: string;
  objectives: string;
  usage: string;
  formats: string;
  preferences: string;
  references: string;
}

const EMPTY_DETAILS: Details = {
  brand: "", website: "", socials: "", product_category: "", outfits: "", sizes: "", measurements: "",
  aesthetic: "", audience: "", objectives: "", usage: "", formats: "", preferences: "", references: "",
};

interface State {
  packageSlug: string | null;
  method: Method | null;
  dayId: string | null;
  sessionId: string | null;
  models: string[];
  modelPreferences: string;
  details: Details;
  addons: Record<string, number>;
  paymentChoice: "deposit" | "full";
  /** Pay for the package with a partnership credit (6c) */
  useCredit: boolean;
  acceptTerms: boolean;
}

const STORAGE_KEY = "vtc-booking-draft";

export interface WizardCustomer {
  name: string;
  email: string;
  brand: string | null;
  website: string | null;
}

export function BookingWizard({
  options: initialOptions,
  customer: initialCustomer,
  initial,
}: {
  options: BookingOptions;
  customer: WizardCustomer | null;
  initial: { packageSlug?: string; dayId?: string };
}) {
  const [options, setOptions] = useState(initialOptions);
  const [customer, setCustomer] = useState(initialCustomer);
  const [state, setState] = useState<State>(() => ({
    packageSlug: initial.packageSlug && initialOptions.packages.some((p) => p.slug === initial.packageSlug) ? initial.packageSlug : null,
    method: null,
    dayId: initial.dayId && initialOptions.days.some((d) => d.id === initial.dayId) ? initial.dayId : null,
    sessionId: null,
    models: [],
    modelPreferences: "",
    details: { ...EMPTY_DETAILS, brand: initialCustomer?.brand ?? "", website: initialCustomer?.website ?? "" },
    addons: {},
    paymentChoice: "deposit",
    useCredit: false,
    acceptTerms: false,
  }));
  const [step, setStep] = useState<StepKey>("package");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);

  // Keep a draft for this browser tab, so signing in or a refresh doesn't lose it
  useEffect(() => {
    if (initial.packageSlug || initial.dayId) return;
    try {
      const saved = sessionStorage.getItem(STORAGE_KEY);
      if (saved) setState((s) => ({ ...s, ...JSON.parse(saved), acceptTerms: false }));
    } catch {
      /* ignore */
    }
  }, [initial.packageSlug, initial.dayId]);
  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      /* ignore */
    }
  }, [state]);

  // Move focus to the new step's heading (screen readers announce it)
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    headingRef.current?.focus();
    headingRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [step]);

  const set = (patch: Partial<State>) => {
    setError(null);
    setState((s) => ({ ...s, ...patch }));
  };

  const pkg = options.packages.find((p) => p.slug === state.packageSlug) ?? null;
  const methods: Method[] = pkg ? pkg.methods : [];
  const daysForChoice = useMemo(
    () =>
      pkg && state.method
        ? options.days.filter((d) => d.packageIds.includes(pkg.id) && d.methods.includes(state.method!) && d.sessions.some((s) => s.packageIds.includes(pkg.id)))
        : [],
    [options.days, pkg, state.method]
  );
  const day: BookableDay | null = options.days.find((d) => d.id === state.dayId) ?? null;
  const session = day?.sessions.find((s) => s.id === state.sessionId) ?? null;
  const modelsNeeded = day && pkg && day.castingPolicy === "customer_choice" ? Math.min(pkg.modelCount, day.models.length) : 0;
  const addons = useMemo(() => (pkg && state.method ? options.addons.filter((a) => a.eligible[pkg.id]?.includes(state.method!)) : []), [options.addons, pkg, state.method]);

  // Partners: a credit pays for an eligible package; otherwise their discount applies (6c)
  const partner = options.partner;
  const creditAllowed = !!partner && !!pkg && partner.credits > 0 && partner.packageIds.includes(pkg.id);
  const useCredit = creditAllowed && state.useCredit;
  const packagePence = pkg ? (useCredit ? 0 : partnerPrice(pkg.promoPricePence ?? pkg.pricePence, partner?.repeatDiscountBp ?? 0)) : 0;
  const price = useMemo(() => {
    if (!pkg) return null;
    const lines = [{ unitPence: packagePence, quantity: 1 }];
    for (const a of addons) {
      const q = state.addons[a.id];
      if (q) lines.push({ unitPence: a.pricePence, quantity: q });
    }
    return priceBooking({
      lines,
      depositBp: effectiveDepositBp(day?.depositBp, pkg.depositBp, options.platformDepositBp),
      vatRated: false,
      vatRateBp: 0,
    });
  }, [pkg, packagePence, addons, state.addons, day?.depositBp, options.platformDepositBp]);
  const paymentChoice = price && !price.depositAllowed ? "full" : state.paymentChoice;

  const steps: StepKey[] = ["package", "method", "date", "models", "details", "addons", "review", ...(customer ? [] : (["account"] as StepKey[]))];
  const index = steps.indexOf(step);

  function check(s: StepKey): string | null {
    if (s === "package" && !pkg) return "Choose a package";
    if (s === "method" && !state.method) return "Choose how you’d like to take part";
    if (s === "date" && (!day || !session)) return "Choose a date and a session";
    if (s === "date" && session && !session.free) return "That session has just been taken. Please choose another.";
    if (s === "models" && day?.castingPolicy === "customer_choice" && state.models.length !== modelsNeeded) {
      return `Choose ${modelsNeeded === 1 ? "one model" : `${modelsNeeded} models`}`;
    }
    if (s === "details" && !state.details.brand.trim()) return "Enter your brand name";
    if (s === "review" && !state.acceptTerms) return "Please read and accept the booking terms";
    return null;
  }

  function go(to: StepKey) {
    setError(null);
    setStep(to);
  }

  function next() {
    const problem = check(step);
    if (problem) {
      setError(problem);
      return;
    }
    if (step === "review") {
      if (customer) void submit();
      else go("account");
      return;
    }
    go(steps[index + 1]);
  }

  async function refreshOptions() {
    const res = await fetch("/api/creative/booking-options", { cache: "no-store" }).catch(() => null);
    const json = await res?.json().catch(() => null);
    if (json?.data) setOptions(json.data);
  }

  async function submit() {
    if (!pkg || !state.method || !session) return;
    setBusy(true);
    setError(null);
    const outfits = parseInt(state.details.outfits, 10);
    const res = await fetch("/api/creative/bookings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        package_slug: pkg.slug,
        method: state.method,
        slot_id: session.id,
        models: day?.castingPolicy === "fixed" ? [] : state.models,
        model_preferences: state.modelPreferences || null,
        details: { ...state.details, outfits: Number.isFinite(outfits) ? outfits : null },
        addons: Object.entries(state.addons)
          .filter(([id, q]) => q > 0 && addons.some((a) => a.id === id))
          .map(([id, quantity]) => ({ id, quantity })),
        payment_choice: paymentChoice,
        use_credit: useCredit,
        accept_terms: state.acceptTerms,
      }),
    }).catch(() => null);
    const json = await res?.json().catch(() => null);
    if (!res?.ok) {
      setBusy(false);
      const code = json?.code;
      setError(json?.error ?? "We couldn’t hold your session. Please try again.");
      if (code === "SLOT_TAKEN" || code === "BOOKING_CLOSED") {
        await refreshOptions();
        set({ sessionId: null });
        setError(json?.error);
        setStep("date");
      } else if (code === "MODEL_UNAVAILABLE") {
        await refreshOptions();
        set({ models: [] });
        setError(json?.error);
        setStep("models");
      } else if (res?.status === 401) {
        setCustomer(null);
        setStep("account");
      }
      return;
    }
    const reference: string = json.data.reference;
    try {
      sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
    // Paid with a credit and nothing else to pay: already reserved
    if (json.data.reserved) {
      window.location.href = `/creative/bookings/${reference}`;
      return;
    }
    // Straight on to SumUp; if that fails, the booking page has a Pay button
    const pay = await fetch(`/api/creative/bookings/${reference}/pay`, { method: "POST" }).catch(() => null);
    const payJson = await pay?.json().catch(() => null);
    if (pay?.ok && payJson?.data?.url) {
      window.location.href = payJson.data.url;
      return;
    }
    window.location.href = `/creative/bookings/${reference}?payerror=1`;
  }

  if (options.packages.length === 0 || !options.termsText) {
    return (
      <div className="border border-white/15 p-6 text-gray-300">
        <p>There’s nothing to book online right now.</p>
        <p className="mt-3">
          <Link href="/creative/availability" className="text-gold underline">Register your availability</Link> or{" "}
          <Link href="/creative/private-production" className="text-gold underline">request a private production</Link>.
        </p>
      </div>
    );
  }

  return (
    <div className="grid gap-10 lg:grid-cols-[1fr_340px]">
      <div>
        <ol aria-label="Booking steps" className="mb-8 flex flex-wrap gap-x-4 gap-y-2 text-xs font-semibold uppercase tracking-wider">
          {[...steps, "pay" as const].map((s, i) => {
            const current = s === step;
            const done = i < index;
            return (
              <li key={s} aria-current={current ? "step" : undefined} className={current ? "text-gold" : done ? "text-gray-200" : "text-gray-500"}>
                <span className="mr-1">{done ? <Check className="inline h-3 w-3" aria-label="done" /> : `${i + 1}.`}</span>
                {s === "pay" ? "Payment" : STEP_LABELS[s]}
              </li>
            );
          })}
        </ol>

        <h2 ref={headingRef} tabIndex={-1} className="scroll-mt-32 font-creative-display text-4xl tracking-wide focus:outline-none">
          {STEP_LABELS[step]}
        </h2>

        <div className="mt-6 space-y-6">
          {step === "package" && (
            <Choices legend="Choose a package">
              {options.packages
                .filter((p) => !day || day.packageIds.includes(p.id))
                .map((p) => (
                  <Choice
                    key={p.id}
                    name="package"
                    checked={state.packageSlug === p.slug}
                    onChange={() => set({ packageSlug: p.slug, method: p.methods.length === 1 ? p.methods[0] : state.method && p.methods.includes(state.method) ? state.method : null, models: [], addons: {} })}
                    title={p.name}
                    aside={
                      <span>
                        {p.promoPricePence != null && <s className="mr-2 text-gray-500">{gbp(p.pricePence)}</s>}
                        {gbp(p.promoPricePence ?? p.pricePence)}
                      </span>
                    }
                  >
                    {p.summary && <p>{p.summary}</p>}
                    <p className="mt-1 text-gray-400">
                      {[
                        p.modelCount ? `${p.modelCount} model${p.modelCount > 1 ? "s" : ""}` : null,
                        p.sessionMinutes ? `${p.sessionMinutes}-minute session` : null,
                        p.photos ? `${p.photos} edited photos` : null,
                        p.videos ? `${p.videos} edited video${p.videos > 1 ? "s" : ""}` : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </Choice>
                ))}
            </Choices>
          )}

          {step === "method" && pkg && (
            <>
              <Choices legend="How would you like to take part?">
                {(["in_person", "remote"] as Method[]).map((m) => {
                  const offered = methods.includes(m);
                  return (
                    <Choice
                      key={m}
                      name="method"
                      disabled={!offered}
                      checked={state.method === m}
                      onChange={() => set({ method: m, dayId: state.dayId && options.days.find((d) => d.id === state.dayId)?.methods.includes(m) ? state.dayId : null, sessionId: null, addons: {} })}
                      title={METHOD_NAMES[m]}
                    >
                      {m === "in_person"
                        ? "Come to the studio for your own session on a shared production day."
                        : "Send us your products and we produce the content for you, following your brief."}
                      {!offered && <span className="mt-1 block text-gray-500">Not available with this package.</span>}
                    </Choice>
                  );
                })}
              </Choices>
              <p className="text-sm text-gray-400">
                Need exclusive use, your own date or a bespoke campaign?{" "}
                <Link href={`/creative/private-production?package=${pkg.slug}`} className="text-gold underline">Request a private production</Link>.
              </p>
            </>
          )}

          {step === "date" && pkg && state.method && (
            <>
              {daysForChoice.length === 0 ? (
                <p className="text-gray-300">
                  There are no dates for this package and option right now.{" "}
                  <Link href={`/creative/availability?package=${pkg.slug}`} className="text-gold underline">Register your availability</Link> and we’ll be in touch.
                </p>
              ) : (
                daysForChoice.map((d) => (
                  <fieldset key={d.id} className="border border-white/15 p-5">
                    <legend className="px-2 font-creative-display text-2xl tracking-wide">{d.title}</legend>
                    <p className="text-sm text-gray-300">
                      {longDate(d.startsAt)}
                      {state.method === "in_person" && d.city ? ` · ${[d.locationName, d.city].filter(Boolean).join(", ")}` : ""}
                      {` · ${d.state.label}`}
                    </p>
                    {d.theme && <p className="mt-1 text-sm text-gray-400">{d.theme}</p>}
                    {d.earlyUntil && (
                      <p className="mt-2 text-sm text-gold" data-testid="early-booking">
                        Partner early booking: opens to everyone on {longDate(d.earlyUntil)}.
                      </p>
                    )}
                    {d.state.conditional && (
                      <p className="mt-2 text-sm text-gray-400">
                        This production goes ahead once it has enough bookings. Until then your reservation is conditional, and if it can’t go ahead you can have a full refund.
                      </p>
                    )}
                    <div className="mt-4 flex flex-wrap gap-2" role="radiogroup" aria-label={`Sessions on ${longDate(d.startsAt)}`}>
                      {d.sessions
                        .filter((s) => s.packageIds.includes(pkg.id))
                        .map((s) => {
                          const checked = state.sessionId === s.id;
                          return (
                            <label
                              key={s.id}
                              className={`cursor-pointer border px-4 py-2 text-sm focus-within:ring-2 focus-within:ring-gold ${
                                !s.free ? "cursor-not-allowed border-white/10 text-gray-600 line-through" : checked ? "border-gold bg-gold text-black" : "border-white/30 hover:border-gold"
                              }`}
                            >
                              <input
                                type="radio"
                                name="session"
                                className="sr-only"
                                disabled={!s.free}
                                checked={checked}
                                onChange={() => set({ dayId: d.id, sessionId: s.id, models: [] })}
                              />
                              {shortTime(s.startsAt)}–{shortTime(s.endsAt)}
                              {!s.free && <span className="sr-only"> (taken)</span>}
                            </label>
                          );
                        })}
                    </div>
                    {d.sessions.length > 0 && d.sessions.every((s) => !s.free) && (
                      <p className="mt-3 text-sm text-gray-400">
                        Fully booked. <Link href={`/creative/waitlist?day=${d.id}`} className="text-gold underline">Join the waiting list</Link> and we’ll contact you if a session becomes free.
                      </p>
                    )}
                  </fieldset>
                ))
              )}
              <p className="text-sm text-gray-400">
                None of these suit you? <Link href={`/creative/availability?package=${pkg.slug}`} className="text-gold underline">Tell us when you’re free</Link>.
              </p>
            </>
          )}

          {step === "models" && day && pkg && (
            <>
              {day.models.length === 0 ? (
                <p className="text-gray-300">Models for this date are still being confirmed. Our team will cast your session and tell you who you’ll work with.</p>
              ) : day.castingPolicy === "fixed" ? (
                <p className="text-gray-300">On this date you’ll work with the models below.</p>
              ) : day.castingPolicy === "customer_choice" ? (
                <p className="text-gray-300">
                  Choose {modelsNeeded === 1 ? "one model" : `${modelsNeeded} models`} for your session.
                </p>
              ) : (
                <p className="text-gray-300">Our team confirms casting for this date. Tick any models you’d prefer and we’ll do our best to match them.</p>
              )}
              {day.models.length > 0 && (
                <fieldset>
                  <legend className="sr-only">Models</legend>
                  <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                    {day.models.map((m) => {
                      const chosen = day.castingPolicy === "fixed" || state.models.includes(m.id);
                      const full = day.castingPolicy === "customer_choice" && !chosen && state.models.length >= modelsNeeded;
                      return (
                        <label key={m.id} className={`block border p-3 focus-within:ring-2 focus-within:ring-gold ${chosen ? "border-gold" : "border-white/15"} ${day.castingPolicy === "fixed" ? "" : "cursor-pointer"}`}>
                          <div className="aspect-[3/4] overflow-hidden bg-charcoal">
                            {m.imageSrc && (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={m.imageSrc} alt="" loading="lazy" className="h-full w-full object-cover" />
                            )}
                          </div>
                          <div className="mt-3 flex items-start gap-2">
                            {day.castingPolicy !== "fixed" && (
                              <input
                                type="checkbox"
                                className="mt-1 h-4 w-4 accent-gold"
                                checked={chosen}
                                disabled={full}
                                onChange={(e) => set({ models: e.target.checked ? [...state.models, m.id] : state.models.filter((x) => x !== m.id) })}
                              />
                            )}
                            <span>
                              <span className="block font-creative-display text-xl tracking-wide">{m.name}</span>
                              {m.categories.length > 0 && <span className="block text-xs uppercase tracking-wider text-gold">{m.categories.join(" · ")}</span>}
                              {Object.keys(m.measurements).length > 0 && (
                                <span className="mt-1 block text-xs text-gray-400">
                                  {Object.entries(m.measurements).map(([k, v]) => `${k} ${v}`).join(" · ")}
                                </span>
                              )}
                              {m.experience && <span className="mt-1 block text-xs text-gray-400">{m.experience}</span>}
                            </span>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
              )}
              {day.castingPolicy === "admin_led" && (
                <Area label="Anything about casting? (optional)" value={state.modelPreferences} onChange={(v) => set({ modelPreferences: v })} />
              )}
            </>
          )}

          {step === "details" && (
            <div className="space-y-5">
              <p className="text-sm text-gray-400">This helps us plan your session. You can send mood boards and product photos to us by email after booking.</p>
              <Input label="Brand name" required value={state.details.brand} onChange={(v) => setDetail("brand", v)} autoComplete="organization" />
              <div className="grid gap-5 sm:grid-cols-2">
                <Input label="Website (optional)" value={state.details.website} onChange={(v) => setDetail("website", v)} autoComplete="url" />
                <Input label="Social media (optional)" value={state.details.socials} onChange={(v) => setDetail("socials", v)} />
                <Input label="Product category" value={state.details.product_category} onChange={(v) => setDetail("product_category", v)} />
                <Input label="Number of outfits or products" inputMode="numeric" value={state.details.outfits} onChange={(v) => setDetail("outfits", v.replace(/[^0-9]/g, ""))} />
                <Input label="Clothing sizes" value={state.details.sizes} onChange={(v) => setDetail("sizes", v)} />
                <Input label="Garment measurements (optional)" value={state.details.measurements} onChange={(v) => setDetail("measurements", v)} />
              </div>
              <Area label="Brand aesthetic" value={state.details.aesthetic} onChange={(v) => setDetail("aesthetic", v)} />
              <Area label="Target audience" value={state.details.audience} onChange={(v) => setDetail("audience", v)} />
              <Area label="What is the content for?" value={state.details.objectives} onChange={(v) => setDetail("objectives", v)} />
              <div className="grid gap-5 sm:grid-cols-2">
                <Input label="Where you’ll use it" value={state.details.usage} onChange={(v) => setDetail("usage", v)} />
                <Input label="Formats you need" value={state.details.formats} onChange={(v) => setDetail("formats", v)} />
              </div>
              <Area label="Creative preferences (optional)" value={state.details.preferences} onChange={(v) => setDetail("preferences", v)} />
              <Area label="Links to references or mood boards (optional)" value={state.details.references} onChange={(v) => setDetail("references", v)} />
            </div>
          )}

          {step === "addons" && (
            <>
              {addons.length === 0 ? (
                <p className="text-gray-300">There are no extras to add online for this package. You can ask us about extras after booking.</p>
              ) : (
                <fieldset className="space-y-3">
                  <legend className="sr-only">Extras</legend>
                  {addons.map((a) => {
                    const q = state.addons[a.id] ?? 0;
                    const setQ = (n: number) => set({ addons: { ...state.addons, [a.id]: Math.max(0, Math.min(a.maxQuantity, n)) } });
                    return (
                      <div key={a.id} className="flex flex-wrap items-center justify-between gap-3 border border-white/15 p-4">
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold">{a.name}</p>
                          {a.description && <p className="text-sm text-gray-400">{a.description}</p>}
                          <p className="text-sm text-gold">
                            {gbp(a.pricePence)}
                            {a.pricing === "per_unit" ? " each" : ""}
                          </p>
                        </div>
                        {a.pricing === "fixed" || a.maxQuantity === 1 ? (
                          <label className="flex items-center gap-2 text-sm">
                            <input type="checkbox" className="h-4 w-4 accent-gold" checked={q > 0} onChange={(e) => setQ(e.target.checked ? 1 : 0)} />
                            Add<span className="sr-only"> {a.name}</span>
                          </label>
                        ) : (
                          <label className="flex items-center gap-2 text-sm">
                            Quantity<span className="sr-only"> of {a.name}</span>
                            <select className={`${inputClass} mt-0 w-24`} value={q} onChange={(e) => setQ(Number(e.target.value))}>
                              {Array.from({ length: a.maxQuantity + 1 }, (_, i) => (
                                <option key={i} value={i}>
                                  {i}
                                </option>
                              ))}
                            </select>
                          </label>
                        )}
                      </div>
                    );
                  })}
                </fieldset>
              )}
            </>
          )}

          {step === "review" && pkg && day && session && price && (
            <>
              <Summary pkg={pkg.name} method={state.method!} day={day} session={session} price={price} addonLines={addonLines()} vatRegistered={options.vatRegistered} />
              {creditAllowed && (
                <label className="flex items-start gap-3 border border-gold/60 p-5" data-testid="use-credit">
                  <input type="checkbox" className="mt-1 h-5 w-5 accent-gold" checked={state.useCredit} onChange={(e) => set({ useCredit: e.target.checked })} />
                  <span>
                    <span className="font-semibold">Use a partnership credit for {pkg.name}</span>
                    <span className="block text-sm text-gray-300">
                      You have {partner!.credits} credit{partner!.credits === 1 ? "" : "s"}. {addonLines().length > 0 ? "Additional services are still paid by card." : "Nothing more to pay."}
                    </span>
                  </span>
                </label>
              )}
              {!useCredit && partner && partner.repeatDiscountBp > 0 && (
                <p className="text-sm text-gold">Your partner price: {partner.repeatDiscountBp / 100}% off the package.</p>
              )}
              {price.depositAllowed && (
                <Choices legend="How much would you like to pay now?">
                  <Choice name="pay" checked={paymentChoice === "deposit"} onChange={() => set({ paymentChoice: "deposit" })} title={`Reservation deposit: ${gbp(price.depositPence)}`}>
                    The remaining {gbp(price.balancePence)} is due {day.paymentDeadline ? `by ${longDate(day.paymentDeadline)}` : "before the production date"}.
                  </Choice>
                  <Choice name="pay" checked={paymentChoice === "full"} onChange={() => set({ paymentChoice: "full" })} title={`Pay in full: ${gbp(price.totalPence)}`}>
                    Nothing more to pay later.
                  </Choice>
                </Choices>
              )}
              <div className="border border-white/15 p-5">
                <p className="font-semibold">Your production date isn’t confirmed yet</p>
                <p className="mt-1 text-sm text-gray-300">
                  {useCredit && price.totalPence === 0
                    ? "Your credit reserves your session. The production goes ahead once VersaTalent confirms the day; we’ll show the confirmation on your booking. If we can’t confirm it, your credit comes back or you choose another date."
                    : "Your payment reserves your session. The production goes ahead once VersaTalent confirms the day; we’ll show the confirmation on your booking. If we can’t confirm it, you choose between a full refund and another date."}
                </p>
              </div>
              <details className="border border-white/15 p-5">
                <summary className="cursor-pointer font-semibold text-gold focus:outline-none focus-visible:ring-2 focus-visible:ring-gold">Read the booking terms</summary>
                <div className="mt-4 space-y-3 whitespace-pre-line text-sm leading-relaxed text-gray-300">{options.termsText}</div>
              </details>
              <label className="flex items-start gap-3">
                <input type="checkbox" className="mt-1 h-5 w-5 accent-gold" checked={state.acceptTerms} onChange={(e) => set({ acceptTerms: e.target.checked })} />
                <span>I have read and accept the booking terms, including the cancellation, refund and content usage terms.</span>
              </label>
            </>
          )}

          {step === "account" && (
            <SignInOrRegister
              intro={<p className="mb-6 text-gray-300">Sign in or create an account to finish your booking. You’ll use it to see your booking and pay any balance.</p>}
              onDone={async () => {
                const me = await fetch("/api/creative/account/me").then((r) => r.json()).catch(() => null);
                if (me?.data) {
                  setCustomer(me.data);
                  setStep("review");
                }
              }}
            />
          )}

          {error && <FormError>{error}</FormError>}

          {step !== "account" && (
            <div className="flex flex-wrap items-center gap-3 pt-2">
              {index > 0 && (
                <button type="button" onClick={() => go(steps[index - 1])} className="border border-white/40 px-6 py-3 text-sm font-semibold uppercase tracking-wider hover:border-gold hover:text-gold focus:outline-none focus-visible:ring-2 focus-visible:ring-gold">
                  Back
                </button>
              )}
              <button type="button" onClick={next} disabled={busy} className={buttonClass}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
                {step === "review" ? (customer ? (busy ? "Holding your session…" : useCredit && price?.totalPence === 0 ? "Book with your credit" : `Continue to payment`) : "Continue") : "Continue"}
              </button>
              {step === "review" && customer && <span className="text-xs text-gray-400">Signed in as {customer.email}.{useCredit && price?.totalPence === 0 ? "" : " You’ll pay securely on SumUp’s page."}</span>}
            </div>
          )}
        </div>
      </div>

      <aside aria-label="Your booking" className="h-fit border border-white/15 bg-charcoal p-5 lg:sticky lg:top-32">
        <p className="font-creative-display text-2xl tracking-wide">Your booking</p>
        <dl className="mt-4 space-y-2 text-sm">
          <Row label="Package">{pkg?.name ?? "Not chosen"}</Row>
          {state.method && <Row label="Taking part">{METHOD_NAMES[state.method]}</Row>}
          {day && session && (
            <Row label="Session">
              {longDate(day.startsAt)}, {shortTime(session.startsAt)}–{shortTime(session.endsAt)}
            </Row>
          )}
          {day && state.models.length > 0 && day.castingPolicy !== "fixed" && (
            <Row label={day.castingPolicy === "customer_choice" ? "Models" : "Preferred"}>{day.models.filter((m) => state.models.includes(m.id)).map((m) => m.name).join(", ")}</Row>
          )}
          {addonLines().map((l) => (
            <Row key={l.name} label={l.quantity > 1 ? `${l.name} × ${l.quantity}` : l.name}>{gbp(l.totalPence)}</Row>
          ))}
        </dl>
        {price && (
          <dl className="mt-4 space-y-1 border-t border-white/15 pt-4 text-sm">
            {useCredit && <Row label="Package">Paid with a partnership credit</Row>}
            <Row label="Total">{gbp(price.totalPence)}</Row>
            {price.depositAllowed && paymentChoice === "deposit" && (
              <>
                <Row label="Due now (deposit)">{gbp(price.depositPence)}</Row>
                <Row label="Balance later">{gbp(price.balancePence)}</Row>
              </>
            )}
            {!options.vatRegistered && <p className="pt-1 text-xs text-gray-400">No VAT: VersaTalent Management Ltd is not VAT registered.</p>}
          </dl>
        )}
      </aside>
    </div>
  );

  function setDetail(key: keyof Details, value: string) {
    set({ details: { ...state.details, [key]: value } });
  }

  function addonLines() {
    return addons
      .filter((a) => (state.addons[a.id] ?? 0) > 0)
      .map((a) => ({ name: a.name, quantity: state.addons[a.id], totalPence: a.pricePence * state.addons[a.id] }));
  }
}

function Summary({
  pkg,
  method,
  day,
  session,
  price,
  addonLines,
  vatRegistered,
}: {
  pkg: string;
  method: Method;
  day: BookableDay;
  session: { startsAt: string; endsAt: string };
  price: ReturnType<typeof priceBooking>;
  addonLines: { name: string; quantity: number; totalPence: number }[];
  vatRegistered: boolean;
}) {
  return (
    <dl className="grid gap-x-6 gap-y-2 border border-white/15 p-5 text-sm sm:grid-cols-[180px_1fr]">
      <dt className="text-gray-400">Production</dt>
      <dd>
        {day.title} · {longDate(day.startsAt)}
      </dd>
      <dt className="text-gray-400">Your session</dt>
      <dd>
        {shortTime(session.startsAt)}–{shortTime(session.endsAt)} · {METHOD_NAMES[method]}
      </dd>
      <dt className="text-gray-400">Production status</dt>
      <dd>{day.state.label}</dd>
      <dt className="text-gray-400">{pkg}</dt>
      <dd>{gbp(price.totalPence - addonLines.reduce((s, l) => s + l.totalPence, 0) - price.vatPence)}</dd>
      {addonLines.map((l) => (
        <FragmentRow key={l.name} label={l.quantity > 1 ? `${l.name} × ${l.quantity}` : l.name} value={gbp(l.totalPence)} />
      ))}
      <dt className="text-gray-400">VAT</dt>
      <dd>{vatRegistered ? gbp(price.vatPence) : "None (not VAT registered)"}</dd>
      <dt className="font-semibold">Total</dt>
      <dd className="font-semibold">{gbp(price.totalPence)}</dd>
      {day.paymentDeadline && (
        <>
          <dt className="text-gray-400">Payment deadline</dt>
          <dd>{longDate(day.paymentDeadline)}</dd>
        </>
      )}
      {method === "remote" && day.garmentDeadline && (
        <>
          <dt className="text-gray-400">Send your products by</dt>
          <dd>{longDate(day.garmentDeadline)}</dd>
        </>
      )}
    </dl>
  );
}

function FragmentRow({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt className="text-gray-400">{label}</dt>
      <dd>{value}</dd>
    </>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-gray-400">{label}</dt>
      <dd className="text-right">{children}</dd>
    </div>
  );
}

function Choices({ legend, children }: { legend: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-3">
      <legend className="mb-3 text-sm font-semibold text-gray-100">{legend}</legend>
      {children}
    </fieldset>
  );
}

function Choice({
  name,
  checked,
  onChange,
  title,
  aside,
  disabled,
  children,
}: {
  name: string;
  checked: boolean;
  onChange: () => void;
  title: string;
  aside?: ReactNode;
  disabled?: boolean;
  children?: ReactNode;
}) {
  return (
    <label
      className={`flex gap-3 border p-4 focus-within:ring-2 focus-within:ring-gold ${disabled ? "cursor-not-allowed border-white/10 text-gray-500" : checked ? "cursor-pointer border-gold" : "cursor-pointer border-white/20 hover:border-white/50"}`}
    >
      <input type="radio" name={name} className="mt-1 h-4 w-4 flex-shrink-0 accent-gold" checked={checked} disabled={disabled} onChange={onChange} />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="font-creative-display text-2xl tracking-wide">{title}</span>
          {aside && <span className="text-gold">{aside}</span>}
        </span>
        {children && <span className="mt-1 block text-sm text-gray-300">{children}</span>}
      </span>
    </label>
  );
}

function Input({
  label,
  value,
  onChange,
  required,
  ...rest
}: { label: string; value: string; onChange: (v: string) => void; required?: boolean } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange" | "value">) {
  const id = `f-${label.replace(/\W+/g, "-").toLowerCase()}`;
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-semibold text-gray-100">
        {label}
      </label>
      <input id={id} className={inputClass} value={value} required={required} onChange={(e) => onChange(e.target.value)} {...rest} />
    </div>
  );
}

function Area({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const id = `f-${label.replace(/\W+/g, "-").toLowerCase()}`;
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-semibold text-gray-100">
        {label}
      </label>
      <textarea id={id} rows={3} className={inputClass} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}
