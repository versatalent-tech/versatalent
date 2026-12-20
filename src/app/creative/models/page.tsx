import type { Metadata } from "next";
import { EmptyNote, ModelCard, PageIntro, Section } from "@/components/creative/public/ui";
import { listPublicModels } from "@/lib/db/repositories/creative-public";
import { ScrollToHash } from "@/components/creative/public/ScrollToHash";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
  title: "Our Models | VersaTalent Creative",
  description:
    "Meet the VersaTalent models available for brand shoots: measurements, portfolios and the production dates you can book them on.",
  path: "/creative/models",
});

export default async function CreativeModelsPage() {
  const models = await listPublicModels();
  return (
    <>
      {/* Talent pages link straight to a model's card */}
      <ScrollToHash />
      <PageIntro title="Our models">
        <p>Professional VersaTalent models available for Creative productions. Each production date lists the models taking part.</p>
      </PageIntro>
      <Section title="Available for Creative productions">
        {models.length === 0 ? (
          <EmptyNote>Model profiles are on their way. Please check back soon.</EmptyNote>
        ) : (
          <div className="grid grid-cols-1 gap-10 sm:grid-cols-2 lg:grid-cols-3">
            {models.map((m) => (
              <ModelCard key={m.id} model={m} detailed />
            ))}
          </div>
        )}
      </Section>
    </>
  );
}
