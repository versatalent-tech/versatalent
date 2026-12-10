"use client";

import { useState } from "react";
import { Copy, Loader2, Pencil, Plus, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api, errorMessage } from "@/components/crm/shared";
import { PackageEditor } from "@/components/creative/admin/PackageEditor";
import { CreativeShell, FeatureOff, METHOD_LABELS, Pill, gbp, useCatalogue } from "@/components/creative/admin/shared";
import type { CreativePackage } from "@/lib/db/repositories/creative-catalogue";

const STATUS_STYLES: Record<string, string> = {
  draft: "bg-gray-100 text-gray-700",
  published: "bg-green-100 text-green-800",
  archived: "bg-red-50 text-red-700",
};

export default function CreativePackagesPage() {
  const { data, error, off, reload } = useCatalogue();
  const [editing, setEditing] = useState<CreativePackage | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const act = async (pkg: CreativePackage, label: string, run: () => Promise<unknown>) => {
    setBusy(pkg.id + label);
    setMessage(null);
    try {
      await run();
      await reload();
    } catch (err) {
      setMessage(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const patch = (pkg: CreativePackage, json: Record<string, unknown>, label: string) =>
    act(pkg, label, () => api(`/api/admin/creative/packages/${pkg.id}`, { method: "PATCH", json }));

  const duplicate = (pkg: CreativePackage) => {
    const slug = window.prompt("Web address for the copy (lower-case, dashes)", `${pkg.slug}-copy`);
    if (slug) act(pkg, "copy", () => api(`/api/admin/creative/packages/${pkg.id}/duplicate`, { method: "POST", json: { slug } }));
  };

  return (
    <CreativeShell
      title="Packages"
      subtitle="What customers can book. Edits are saved as new versions; existing bookings keep what they agreed."
      actions={
        data && (
          <Button
            onClick={() => {
              setEditing(null);
              setOpen(true);
            }}
          >
            <Plus className="mr-2 h-4 w-4" /> New package
          </Button>
        )
      }
    >
      {off && <FeatureOff />}
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {message && <p role="alert" className="mb-4 rounded bg-red-50 p-3 text-sm text-red-700">{message}</p>}
      {!data && !off && !error && <Loader2 className="h-6 w-6 animate-spin text-gray-400" />}
      {data && (
        <div className="space-y-3">
          {data.packages.map((pkg) => {
            const c = pkg.current;
            return (
              <article key={pkg.id} className="rounded-lg border bg-white p-4" data-testid={`package-${pkg.slug}`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="flex flex-wrap items-center gap-2 text-lg font-semibold">
                      {c.name}
                      <Pill className={STATUS_STYLES[pkg.status]}>{pkg.status}</Pill>
                      {pkg.featured && <Pill className="bg-gold/20 text-black">featured</Pill>}
                      <span className="text-xs font-normal text-gray-500">v{c.version}</span>
                    </h2>
                    <p className="text-sm text-gray-600">{c.summary}</p>
                    <p className="mt-1 text-sm">
                      <strong>{c.pricing === "from" ? `From ${gbp(c.pricePence, { whole: true })}` : gbp(c.pricePence, { whole: true })}</strong>
                      {c.promoPricePence !== null && <span className="ml-2 text-green-700">Promotion {gbp(c.promoPricePence)}</span>}
                      <span className="ml-2 text-gray-500">
                        {c.modelCount} model{c.modelCount === 1 ? "" : "s"}
                        {c.sessionMinutes ? ` · ${c.sessionMinutes} min` : ""} · {c.photos} photos · {c.videos} videos ·{" "}
                        {c.methods.map((m) => METHOD_LABELS[m]).join(", ")}
                      </span>
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" onClick={() => { setEditing(pkg); setOpen(true); }}>
                      <Pencil className="mr-1 h-3.5 w-3.5" /> Edit
                    </Button>
                    {pkg.status !== "published" && pkg.status !== "archived" && (
                      <Button size="sm" disabled={busy !== null} onClick={() => patch(pkg, { status: "published" }, "publish")}>
                        Publish
                      </Button>
                    )}
                    {pkg.status === "published" && (
                      <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => patch(pkg, { status: "draft" }, "unpublish")}>
                        Unpublish
                      </Button>
                    )}
                    <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => patch(pkg, { featured: !pkg.featured }, "feature")}>
                      <Star className="mr-1 h-3.5 w-3.5" /> {pkg.featured ? "Unfeature" : "Feature"}
                    </Button>
                    <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => duplicate(pkg)}>
                      <Copy className="mr-1 h-3.5 w-3.5" /> Duplicate
                    </Button>
                    {pkg.status !== "archived" ? (
                      <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => patch(pkg, { status: "archived" }, "archive")}>
                        Archive
                      </Button>
                    ) : (
                      <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => patch(pkg, { status: "draft" }, "restore")}>
                        Restore
                      </Button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
      {data && <PackageEditor pkg={editing} open={open} addons={data.addons} onOpenChange={setOpen} onSaved={reload} />}
    </CreativeShell>
  );
}
