"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AlertCircle, Crown, Info, Instagram, Loader2, Lock, Minus, Plus, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { HONEYPOT_FIELD } from "@/lib/crm/types";
import { PhoneTapControl } from "@/components/staff/PhoneTapControl";
import { usePhoneCardTaps } from "@/lib/hooks/usePhoneCardTaps";
import {
  AGE_RANGES,
  HEARD_FROM,
  formatPrice,
  normaliseInstagram,
  ticketCheckoutKey,
  type CardMember,
  type PublicTicketEvent,
} from "@/lib/tickets/types";

const selectClass =
  "flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring";

function Label({ children, htmlFor }: { children: React.ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 block text-sm font-medium">
      {children}
    </label>
  );
}

/** Where the buyer came from: campaign tags on the link, and the site that sent them */
function readTracking() {
  const params = new URLSearchParams(window.location.search);
  let referrer: string | null = null;
  try {
    if (document.referrer && new URL(document.referrer).host !== window.location.host) referrer = document.referrer.slice(0, 300);
  } catch {
    // ignore unreadable referrers
  }
  const from = params.get("from");
  return {
    source: from === "pass" ? "member_pass" : from === "card" ? "card_tap" : "website",
    utm_source: params.get("utm_source"),
    utm_medium: params.get("utm_medium"),
    utm_campaign: params.get("utm_campaign"),
    referrer,
  };
}

const tierLabel = (tier: string | null) => (tier ? `${tier.charAt(0).toUpperCase()}${tier.slice(1)} member` : "member");

const checkoutKey = ticketCheckoutKey;
/**
 * The order on its way to SumUp (see ticketCheckoutKey), with what was typed,
 * so the form can be filled in again if the browser reloads it on the way back
 */
type Draft = {
  form: Record<string, string>;
  quantities: Record<string, number>;
  marketing: boolean;
  memberEmail: string;
};
type LeftCheckout = { id: string; k: string; orderUrl: string; draft?: Draft };

/** One cancel request per order, however many times the page checks */
const cancelling = new Map<string, Promise<{ ok: boolean; status?: string }>>();
function cancelLeftOrder(left: LeftCheckout) {
  let request = cancelling.get(left.id);
  if (!request) {
    request = fetch(`/api/tickets/orders/${encodeURIComponent(left.id)}/cancel`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ k: left.k }),
    })
      .then(async (response) => {
        const body = await response.json().catch(() => ({}));
        return { ok: response.ok, status: body.data?.status as string | undefined };
      })
      .catch(() => ({ ok: false }));
    cancelling.set(left.id, request);
  }
  return request;
}

export function TicketPurchase({
  event: initialEvent,
  poundsPerPoint,
  member,
}: {
  event: PublicTicketEvent;
  poundsPerPoint: number | null;
  /** Opened from a membership card: points go to this member */
  member?: CardMember | null;
}) {
  // The buyer can unlink the card ("Not you?"); the form is never filled in from it
  const [linked, setLinked] = useState<CardMember | null>(member ?? null);
  // Ticket types as this buyer sees them (a Founding member's card unlocks early access)
  const [event, setEvent] = useState<PublicTicketEvent>(initialEvent);
  // Came back from SumUp without paying: the order was cancelled
  const [notice, setNotice] = useState<string | null>(null);
  const [returning, setReturning] = useState(false);
  // Buying with a different email than their membership's
  const [memberEmail, setMemberEmail] = useState("");
  const [cardError, setCardError] = useState<string | null>(null);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [form, setForm] = useState({
    first_name: "",
    last_name: "",
    email: "",
    phone: "",
    instagram: "",
    city: "",
    age_range: "",
    heard_from: "",
  });
  const [marketing, setMarketing] = useState(false);
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [trap, setTrap] = useState("");
  const [tracking, setTracking] = useState<ReturnType<typeof readTracking> | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setTracking(readTracking()), []);

  const refreshTickets = useCallback(
    async (memberId: string | null) => {
      try {
        const query = memberId ? `?member=${encodeURIComponent(memberId)}` : "";
        const response = await fetch(`/api/events/${encodeURIComponent(initialEvent.id)}/tickets${query}`, { cache: "no-store" });
        const body = await response.json();
        if (!body.success) return;
        const fresh: PublicTicketEvent = body.data;
        setEvent(fresh);
        // Keep chosen quantities within what can be bought now
        setQuantities((q) =>
          Object.fromEntries(
            fresh.ticket_types.filter((t) => t.on_sale).map((t) => [t.id, Math.min(q[t.id] ?? 0, t.max_per_order)])
          )
        );
      } catch {
        // keep what's shown
      }
    },
    [initialEvent.id]
  );

  // A card tapped (or unlinked) after the page opened: early access may change
  const linkedId = linked?.id ?? null;
  const initialMemberId = member?.id ?? null;
  useEffect(() => {
    if (linkedId !== initialMemberId) refreshTickets(linkedId);
  }, [linkedId, initialMemberId, refreshTickets]);

  /**
   * Back from SumUp's page without paying: cancel that order so its tickets
   * go back on sale, and say so. If it was paid after all, show the order.
   */
  const handleReturn = useCallback(async () => {
    let left: LeftCheckout | null = null;
    try {
      left = JSON.parse(sessionStorage.getItem(checkoutKey(initialEvent.id)) ?? "null");
    } catch {
      left = null;
    }
    setSubmitting(false);
    if (!left?.id || !left.k) return;
    setReturning(true);
    try {
      const result = await cancelLeftOrder(left);
      if (result.ok && result.status === "paid") {
        sessionStorage.removeItem(checkoutKey(initialEvent.id));
        window.location.href = left.orderUrl;
        return;
      }
      if (!result.ok) throw new Error("cancel failed");
      sessionStorage.removeItem(checkoutKey(initialEvent.id));
      if (left.draft) {
        const draft = left.draft;
        setForm((f) => ({ ...f, ...draft.form }));
        setQuantities(draft.quantities ?? {});
        setMarketing(!!draft.marketing);
        setMemberEmail(draft.memberEmail ?? "");
      }
      if (result.status === "cancelled") {
        setNotice("Payment cancelled. You haven't been charged, and the tickets have been released. Your details are still below if you want to try again.");
      }
      await refreshTickets(linkedId);
    } catch {
      setNotice("You left the payment page before paying. If you didn't finish paying, you haven't been charged: you can start again below.");
    } finally {
      setReturning(false);
    }
  }, [initialEvent.id, linkedId, refreshTickets]);

  const handleReturnRef = useRef(handleReturn);
  handleReturnRef.current = handleReturn;
  useEffect(() => {
    handleReturnRef.current();
    // The browser can bring this page back exactly as it was left (still "processing"): check again then
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) handleReturnRef.current();
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);

  // A membership card held to an Android phone links it, as a tap that opened this page does
  const phone = usePhoneCardTaps(
    async (uid) => {
      setCardError(null);
      try {
        const response = await fetch("/api/tickets/card", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ card_uid: uid }),
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok || !body.success) throw new Error(body.error || "Couldn't read the card");
        setLinked(body.data);
      } catch (err) {
        setCardError(err instanceof Error ? err.message : "Couldn't read the card");
      }
    },
    { paused: !!linked || submitting }
  );

  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  const onSale = event.ticket_types.filter((t) => t.on_sale);
  const currency = onSale[0]?.currency ?? "GBP";
  const { count, total, earlyCount } = useMemo(() => {
    let count = 0;
    let total = 0;
    let earlyCount = 0;
    for (const t of event.ticket_types) {
      const q = quantities[t.id] ?? 0;
      count += q;
      total += q * t.price_cents;
      if (t.early) earlyCount += q;
    }
    return { count, total, earlyCount };
  }, [quantities, event.ticket_types]);

  const memberEarlyLeft = event.early_access?.member_left ?? null;
  const earlyOpen = event.ticket_types.some((t) => t.early);
  const change = (id: string, delta: number, max: number) =>
    setQuantities((q) => ({ ...q, [id]: Math.max(0, Math.min(max, (q[id] ?? 0) + delta)) }));

  const instagramHandle = form.instagram ? normaliseInstagram(form.instagram) : null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (count === 0) return setError("Choose at least one ticket.");
    if (!form.first_name.trim() || !form.last_name.trim()) return setError("Enter your first and last name.");
    if (!form.email.trim()) return setError("Enter your email address.");
    if (!instagramHandle) return setError("Enter your Instagram username, e.g. @yourname.");
    if (!acceptTerms) return setError("Please accept the ticket terms to continue.");

    setSubmitting(true);
    setNotice(null);
    try {
      const response = await fetch("/api/tickets/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          event_id: event.id,
          items: Object.entries(quantities)
            .filter(([, q]) => q > 0)
            .map(([ticket_type_id, quantity]) => ({ ticket_type_id, quantity })),
          ...form,
          marketing_consent: marketing,
          accept_terms: true,
          ...(tracking ?? {}),
          member: linked?.id ?? null,
          member_email: linked ? null : memberEmail.trim() || null,
          [HONEYPOT_FIELD]: trap,
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body.success) throw new Error(body.error || "Something went wrong. Please try again.");
      if (body.data.paymentUrl) {
        const k = new URL(body.data.orderUrl, window.location.origin).searchParams.get("k") ?? "";
        const left: LeftCheckout = {
          id: body.data.orderId,
          k,
          orderUrl: body.data.orderUrl,
          draft: { form, quantities, marketing, memberEmail },
        };
        sessionStorage.setItem(checkoutKey(event.id), JSON.stringify(left));
      }
      window.location.href = body.data.paymentUrl ?? body.data.orderUrl; // SumUp's secure payment page, or the order for free tickets
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
      setSubmitting(false);
    }
  };

  if (event.ticket_types.length === 0 && event.hidden_member_tickets) {
    return (
      <div className="space-y-3 rounded-lg border bg-gray-50 p-6 text-gray-700">
        <p className="flex items-start gap-2 font-medium">
          <Crown className="mt-0.5 h-4 w-4 flex-shrink-0 text-gold" /> Tickets for this event are for certain members only.
        </p>
        <p className="text-sm">
          {linked
            ? `None are open to ${linked.first_name}'s membership.`
            : "Tap your membership card on your phone and choose this event from your member pass."}
        </p>
        {!linked && <PhoneTapControl state={phone.state} onStart={phone.start} tone="light" />}
        {cardError && <p className="text-sm text-red-700">{cardError}</p>}
      </div>
    );
  }
  if (event.ticket_types.length === 0) {
    return <p className="rounded-lg border bg-gray-50 p-6 text-gray-600">Tickets for this event aren&apos;t on sale on our website.</p>;
  }

  return (
    <form onSubmit={submit} className="space-y-8" noValidate>
      {/* Spam trap: hidden from people */}
      <p hidden aria-hidden="true">
        <label>
          Leave empty <input value={trap} onChange={(e) => setTrap(e.target.value)} tabIndex={-1} autoComplete="off" />
        </label>
      </p>

      {(notice || returning) && (
        <div role="status" className="flex items-start gap-2 rounded border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {returning ? <Loader2 className="mt-0.5 h-4 w-4 flex-shrink-0 animate-spin" /> : <Info className="mt-0.5 h-4 w-4 flex-shrink-0" />}
          {returning ? "Checking your payment…" : notice}
        </div>
      )}

      {earlyOpen && memberEarlyLeft !== null && (
        <div className="flex items-start gap-2 rounded-lg bg-black p-4 text-sm text-white">
          <Crown className="mt-0.5 h-4 w-4 flex-shrink-0 text-gold" />
          <span>
            <strong className="text-gold">Founding early access.</strong> You can buy before general sale: up to{" "}
            {memberEarlyLeft} early ticket{memberEarlyLeft === 1 ? "" : "s"} for this event.
          </span>
        </div>
      )}

      <fieldset className="space-y-3">
        <legend className="mb-2 text-lg font-semibold">Tickets</legend>
        {event.ticket_types.map((t) => {
          const q = quantities[t.id] ?? 0;
          const atEarlyLimit = t.early && memberEarlyLeft !== null && earlyCount >= memberEarlyLeft;
          return (
            <div key={t.id} className={`flex items-center justify-between gap-4 rounded-lg border p-4 ${t.on_sale ? "" : "opacity-60"}`}>
              <div className="min-w-0">
                <p className="font-medium">
                  {t.name}
                  {t.early && <span className="ml-2 rounded bg-black px-2 py-0.5 text-xs font-medium text-gold">Founding early access</span>}
                  {t.members && <span className="ml-2 rounded bg-black px-2 py-0.5 text-xs font-medium text-gold">{t.members} only</span>}
                </p>
                {t.description && <p className="text-sm text-gray-600">{t.description}</p>}
                <p className="mt-1 text-sm">
                  <span className="font-semibold">{formatPrice(t.price_cents, t.currency)}</span>
                  {t.note && <span className="ml-2 text-gray-500">{t.note}</span>}
                  {t.on_sale && t.remaining !== null && t.remaining <= 20 && (
                    <span className="ml-2 text-amber-700">Only {t.remaining} left</span>
                  )}
                </p>
              </div>
              {t.on_sale && (
                <div className="flex flex-shrink-0 items-center gap-2" aria-label={`Number of ${t.name} tickets`}>
                  <Button type="button" variant="outline" size="icon" className="h-9 w-9" onClick={() => change(t.id, -1, t.max_per_order)} disabled={q === 0} aria-label="One fewer">
                    <Minus className="h-4 w-4" />
                  </Button>
                  <span className="w-6 text-center font-medium tabular-nums" aria-live="polite">{q}</span>
                  <Button type="button" variant="outline" size="icon" className="h-9 w-9" onClick={() => change(t.id, 1, t.max_per_order)} disabled={q >= t.max_per_order || atEarlyLimit} aria-label="One more">
                    <Plus className="h-4 w-4" />
                  </Button>
                </div>
              )}
            </div>
          );
        })}
        {event.hidden_member_tickets && !linked && (
          <p className="text-sm text-gray-600">
            Some tickets are for certain members only. Members: open this event from your member pass, or tap your card, to see yours.
          </p>
        )}
      </fieldset>

      <fieldset className="space-y-4">
        <legend className="mb-2 text-lg font-semibold">Your details</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="first_name">First name</Label>
            <Input id="first_name" autoComplete="given-name" required value={form.first_name} onChange={set("first_name")} />
          </div>
          <div>
            <Label htmlFor="last_name">Last name</Label>
            <Input id="last_name" autoComplete="family-name" required value={form.last_name} onChange={set("last_name")} />
          </div>
          <div>
            <Label htmlFor="email">Email</Label>
            <Input id="email" type="email" autoComplete="email" required value={form.email} onChange={set("email")} />
          </div>
          <div>
            <Label htmlFor="phone">Phone (optional)</Label>
            <Input id="phone" type="tel" autoComplete="tel" value={form.phone} onChange={set("phone")} />
          </div>
          <div>
            <Label htmlFor="instagram">Instagram</Label>
            <div className="relative">
              <Instagram className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-gray-400" />
              <Input
                id="instagram"
                required
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                placeholder="@yourname"
                className="pl-8"
                value={form.instagram}
                onChange={set("instagram")}
                aria-describedby="instagram-help"
              />
            </div>
            <p id="instagram-help" className={`mt-1 text-xs ${form.instagram && !instagramHandle ? "text-red-600" : "text-gray-500"}`}>
              {form.instagram && !instagramHandle ? "That doesn't look like an Instagram username" : "So we can tag you and share photos from the night"}
            </p>
          </div>
          <div>
            <Label htmlFor="city">Town or city (optional)</Label>
            <Input id="city" autoComplete="address-level2" value={form.city} onChange={set("city")} />
          </div>
          <div>
            <Label htmlFor="age_range">Age (optional)</Label>
            <select id="age_range" className={selectClass} value={form.age_range} onChange={set("age_range")}>
              <option value="">Prefer not to say</option>
              {AGE_RANGES.map((a) => (
                <option key={a} value={a}>{a}</option>
              ))}
            </select>
          </div>
          <div>
            <Label htmlFor="heard_from">How did you hear about this event? (optional)</Label>
            <select id="heard_from" className={selectClass} value={form.heard_from} onChange={set("heard_from")}>
              <option value="">Choose one</option>
              {Object.entries(HEARD_FROM).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </div>
        </div>
        {linked ? (
          <div className="flex items-start gap-2 rounded-lg bg-gold/10 p-3 text-sm text-gray-800">
            <Star className="mt-0.5 h-4 w-4 flex-shrink-0 text-gold" />
            <span>
              Points go to <strong>{linked.first_name}</strong> ({tierLabel(linked.tier)}), the card you tapped
              {poundsPerPoint ? `: 1 point for every £${poundsPerPoint} spent on tickets` : ""}, whichever email you use.{" "}
              <button
                type="button"
                className="text-gold underline"
                onClick={() => {
                  setLinked(null);
                  const url = new URL(window.location.href);
                  url.searchParams.delete("member");
                  window.history.replaceState(null, "", url);
                }}
              >
                Not you?
              </button>
            </span>
          </div>
        ) : (
          <div className="space-y-3 rounded-lg bg-gold/10 p-3 text-sm text-gray-800">
            <p className="flex items-start gap-2">
              <Star className="mt-0.5 h-4 w-4 flex-shrink-0 text-gold" />
              <span>
                {poundsPerPoint
                  ? `Every VIP member earns 1 point for every £${poundsPerPoint} spent on tickets, V•PRIVILEGE Founding members included. `
                  : "Every VIP member collects points on tickets, V•PRIVILEGE Founding members included. "}
                Buying with the email on your membership collects them; otherwise add your membership below.{" "}
                <Link href="/membership" className="text-gold underline" target="_blank">
                  Not a member yet?
                </Link>
              </span>
            </p>
            <div>
              <Label htmlFor="member-email">Your membership email (if different)</Label>
              <Input
                id="member-email"
                type="email"
                autoComplete="off"
                value={memberEmail}
                onChange={(e) => setMemberEmail(e.target.value)}
                placeholder="The email on your VIP membership"
                className="bg-white"
              />
            </div>
            <PhoneTapControl state={phone.state} onStart={phone.start} tone="light" />
            {cardError && <p className="text-red-700">{cardError}</p>}
          </div>
        )}
      </fieldset>

      <div className="space-y-3">
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" checked={marketing} onChange={(e) => setMarketing(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#D4AF37]" />
          <span>Tell me about future VersaTalent events and offers by email. You can unsubscribe at any time.</span>
        </label>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" checked={acceptTerms} onChange={(e) => setAcceptTerms(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#D4AF37]" />
          <span>
            I accept the{" "}
            <Link href="/tickets/terms" target="_blank" className="text-gold underline">
              ticket terms
            </Link>{" "}
            and I&apos;ve read the{" "}
            <Link href="/privacy" target="_blank" className="text-gold underline">
              privacy notice
            </Link>
            .
          </span>
        </label>
      </div>

      {error && (
        <div role="alert" className="flex items-start gap-2 rounded border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" />
          {error}
        </div>
      )}

      <div className="space-y-2">
        <Button type="submit" disabled={submitting || returning || onSale.length === 0} className="w-full bg-gold py-6 text-base text-black hover:bg-gold/90 sm:w-auto sm:px-10">
          {submitting && <Loader2 className="mr-2 h-5 w-5 animate-spin" />}
          {count === 0
            ? "Choose your tickets"
            : total === 0
              ? `Get ${count} free ticket${count === 1 ? "" : "s"}`
              : `Continue to pay ${formatPrice(total, currency)}`}
        </Button>
        {total > 0 && (
          <p className="flex items-center gap-1.5 text-xs text-gray-500">
            <Lock className="h-3.5 w-3.5" /> You&apos;ll pay on SumUp&apos;s secure page. We never see your card details.
          </p>
        )}
      </div>
    </form>
  );
}
