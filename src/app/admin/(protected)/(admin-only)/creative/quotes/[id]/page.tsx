"use client";

import { useParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { CreativeShell, FeatureOff, useCatalogue } from "@/components/creative/admin/shared";
import { QuoteEditor } from "@/components/creative/admin/QuoteEditor";

export default function QuotePage() {
  const { id } = useParams<{ id: string }>();
  const { data, off, error } = useCatalogue();
  if (off) return <CreativeShell title="Quotation"><FeatureOff /></CreativeShell>;
  return (
    <CreativeShell title="Quotation">
      {error ? <p role="alert" className="text-red-700">{error}</p> : data ? <QuoteEditor id={id} catalogue={data} /> : <Loader2 className="h-6 w-6 animate-spin text-gray-400" />}
    </CreativeShell>
  );
}
