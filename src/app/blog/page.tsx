import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { MainLayout } from "@/components/layout/MainLayout";
import { NewsletterForm } from "@/components/layout/NewsletterForm";
import { ArrowUpRight, Mail } from "lucide-react";
import { PageIntro } from "@/components/cinematic/PageIntro";
import { getAllBlogPosts } from "@/lib/db/repositories/blogs";
import { blogPostHref, formatPostDate } from "@/lib/blog";
import type { BlogPost } from "@/lib/db/types";
import { pageMetadata } from "@/lib/seo";

// Newly published posts show up within a minute
// Kept for an hour; saving a post refreshes it at once (api/blogs)
export const revalidate = 3600;

export const metadata: Metadata = pageMetadata({
  title: "Blog | VersaTalent",
  description: "Insights, stories, and news from VersaTalent and our talent.",
  path: "/blog",
});

async function getPublishedPosts(): Promise<BlogPost[]> {
  try {
    const posts = await getAllBlogPosts({ publishedOnly: true });
    // Featured posts first, then newest
    return [...posts.filter((p) => p.featured), ...posts.filter((p) => !p.featured)];
  } catch (error) {
    console.error("[blog] Failed to load posts:", error);
    return [];
  }
}

export default async function BlogPage() {
  const blogPosts = await getPublishedPosts();
  const [featuredPost, ...otherPosts] = blogPosts;

  return (
    <MainLayout>
      <div className="bg-black text-white">
        <PageIntro
          label="Journal"
          title={<>The <span className="text-gold">blog</span></>}
          intro="Insights, stories, and news from our talent and industry experts."
        />

        <div className="container mx-auto px-4 pb-20 md:pb-28">
          {!featuredPost && (
            <p className="border-t border-white/10 py-16 text-center text-white/60">
              New posts are on their way. Subscribe below to hear when they&apos;re published.
            </p>
          )}

          {/* Featured Post */}
          {featuredPost && (
            <Link href={blogPostHref(featuredPost)} className="group mb-20 block" data-reveal>
              <div className="relative aspect-[4/5] overflow-hidden rounded-sm bg-charcoal sm:aspect-[16/9]">
                {featuredPost.image_url && (
                  <Image
                    referrerPolicy="no-referrer"
                    src={featuredPost.image_url}
                    alt={featuredPost.title}
                    fill
                    priority
                    sizes="100vw"
                    className="object-cover transition duration-700 ease-out group-hover:scale-[1.03]"
                  />
                )}
                <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-black via-black/40 to-transparent" />
                <div className="absolute inset-x-0 bottom-0 p-6 md:p-12">
                  <p className="mb-4 flex flex-wrap items-center gap-3 text-xs font-semibold uppercase tracking-[0.25em] text-gold">
                    <span>Featured</span>
                    {featuredPost.category && (
                      <>
                        <span aria-hidden="true" className="text-gold/50">·</span>
                        <span>{featuredPost.category}</span>
                      </>
                    )}
                  </p>
                  <h2 className="vt-glow max-w-4xl font-display text-5xl leading-[0.92] tracking-wide text-white transition-colors group-hover:text-gold sm:text-6xl lg:text-7xl">
                    {featuredPost.title}
                  </h2>
                  {featuredPost.excerpt && (
                    <p className="mt-4 line-clamp-3 max-w-3xl text-white/75 md:text-lg">{featuredPost.excerpt}</p>
                  )}
                  <p className="mt-5 text-xs uppercase tracking-[0.2em] text-white/55">
                    {formatPostDate(featuredPost)} · By {featuredPost.author}
                  </p>
                </div>
              </div>
            </Link>
          )}

          {/* Blog Grid */}
          {otherPosts.length > 0 && (
            <ul className="grid grid-cols-1 gap-x-8 gap-y-14 md:grid-cols-2 lg:grid-cols-3" data-reveal-group>
              {otherPosts.map((post) => (
                <li key={post.id}>
                  <Link href={blogPostHref(post)} className="group block">
                    <div className="relative aspect-[4/3] overflow-hidden rounded-sm bg-charcoal">
                      {post.image_url && (
                        <Image
                          referrerPolicy="no-referrer"
                          src={post.image_url}
                          alt={post.title}
                          fill
                          sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw"
                          className="object-cover grayscale-[30%] transition duration-700 ease-out group-hover:scale-[1.04] group-hover:grayscale-0"
                        />
                      )}
                      <span
                        aria-hidden="true"
                        className="absolute bottom-4 right-4 flex h-10 w-10 items-center justify-center rounded-full border border-white/30 bg-black/30 text-white transition-colors duration-300 group-hover:border-gold group-hover:bg-gold group-hover:text-black"
                      >
                        <ArrowUpRight className="h-4 w-4" />
                      </span>
                    </div>
                    {post.category && (
                      <p className="mt-5 text-xs font-semibold uppercase tracking-[0.2em] text-gold">{post.category}</p>
                    )}
                    <h3 className="mt-3 line-clamp-2 font-display text-4xl leading-none tracking-wide text-white transition-colors group-hover:text-gold">
                      {post.title}
                    </h3>
                    {post.excerpt && <p className="mt-3 line-clamp-3 text-sm text-white/55">{post.excerpt}</p>}
                    <p className="mt-4 border-t border-white/10 pt-4 text-xs uppercase tracking-wider text-white/45">
                      {formatPostDate(post)} · By {post.author}
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Newsletter Subscription Section */}
        <section className="vt-grain border-t border-white/10 bg-charcoal py-20 md:py-28">
          <div className="container mx-auto grid items-center gap-12 px-4 lg:grid-cols-2">
            <div>
              <p className="mb-5 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.3em] text-gold" data-reveal>
                <Mail className="h-4 w-4" aria-hidden="true" />
                Newsletter
              </p>
              <h2 className="vt-glow font-display text-5xl leading-[0.92] tracking-wide sm:text-6xl lg:text-7xl">
                Stay in the <span className="text-gold">loop</span>
              </h2>
              <p className="mt-6 max-w-md text-white/65" data-reveal>
                Get the latest news, exclusive interviews, and behind-the-scenes content delivered straight to your inbox.
              </p>
            </div>
            <div data-reveal>
              <NewsletterForm
                title=""
                description=""
                buttonText="Subscribe Now"
                source="blog_page"
                className="rounded-sm border border-white/15 bg-black/40 p-5"
              />
              <p className="mt-8 text-sm text-white/55">
                Have a story to share?{" "}
                <Link href="/contact" className="font-medium text-gold hover:underline">
                  Get in touch with us
                </Link>
              </p>
            </div>
          </div>
        </section>
      </div>
    </MainLayout>
  );
}
