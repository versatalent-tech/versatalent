"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api, errorMessage } from "@/components/crm/shared";
import { CreativeShell, Pill, gbp, londonDateTime } from "@/components/creative/admin/shared";
import { OWED_STATE_LABELS, reminderMailto, type OwedState } from "@/lib/creative/money-owed";
import type { OwedLine } from "@/lib/db/repositories/creative-money-owed";

const STATE_STYLES: Record<OwedState, string> = {
  overdue: "bg-red-100 text-red-800",
  due_soon: "bg-amber-100 text-amber-900",
  later: "bg-gray-100 text-gray-700",
};

interface Data {
  lines: OwedLine[];
  totals: { balance: number; request: number; refund: number };
  refundsShown: boolean;
}

/** Balances and extra payments still to come in, and refunds still to go out. Reminders are sent by hand. */
export default function MoneyOwedPage() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<Data>("/api/admin/creative/money-owed").then(setData).catch((e) => setError(errorMessage(e)));
  }, []);

  const section = (kind: OwedLine["kind"], title: string, empty: string) => {
    const lines = data!.lines.filter((l) => l.kind === kind);
    return (
      <section className="rounded-lg border bg-white p-4" aria-labelledby={`owed-${kind}`} data-testid={`owed-${kind}`}>
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
          <h2 id={`owed-${kind}`} className="text-lg font-semibold">{title}</h2>
          <span className="text-sm text-gray-600">{lines.length ? `${lines.length} · ${gbp(data!.totals[kind])}` : ""}</span>
        </div>
        {lines.length === 0 ? (
          <p className="text-sm text-gray-600">{empty}</p>
        ) : (
          <ul className="divide-y text-sm">
            {lines.map((l) => (
              <li key={`${l.kind}:${l.requestId ?? l.bookingId}`} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="min-w-0">
                  <Link className="font-medium underline" href={`/admin/creative/bookings?id=${l.bookingId}`}>{l.reference}</Link>{" "}
                  {l.customer.name}{l.customer.brand ? `, ${l.customer.brand}` : ""}
                  <div className="text-xs text-gray-500">
                    {l.dayTitle} · {londonDateTime(l.sessionStartsAt)}
                    {l.reason && ` · ${l.reason}`}
                    {l.dueAt && ` · due ${londonDateTime(l.dueAt)}`}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <strong>{gbp(l.amountPence)}</strong>
                  {l.state && <Pill className={STATE_STYLES[l.state]}>{OWED_STATE_LABELS[l.state]}</Pill>}
                  {l.kind !== "refund" && (
                    <Button asChild size="sm" variant="outline">
                      <a
                        href={reminderMailto({
                          kind: l.kind,
                          email: l.customer.email,
                          name: l.customer.name,
                          reference: l.reference,
                          amountPence: l.amountPence,
                          dueAt: l.dueAt,
                          reason: l.reason ?? undefined,
                          origin: window.location.origin,
                        })}
                      >
                        <Mail className="mr-1 h-3 w-3" />Send a reminder
                      </a>
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  };

  return (
    <CreativeShell title="Money owed" subtitle="Balances and extra payments still to come in. Reminders open in your own mail app; nothing is sent automatically.">
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {!data && !error && <Loader2 className="h-6 w-6 animate-spin text-gray-400" />}
      {data && (
        <div className="space-y-6">
          {section("balance", "Balances", "No balances outstanding.")}
          {section("request", "Extra payment requests", "No unpaid requests.")}
          {data.refundsShown && section("refund", "Refunds due", "No refunds due.")}
        </div>
      )}
    </CreativeShell>
  );
}
