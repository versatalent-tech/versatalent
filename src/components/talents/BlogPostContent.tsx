import Image from "next/image";
import Link from "next/link";
import { NewsletterForm } from "@/components/layout/NewsletterForm";
import { ShareButtons } from "@/components/ui/ShareButtons";
import { BlogBody } from "@/components/blog/BlogBody";
import { blogPostHref, formatPostDate, youtubeEmbedUrl } from "@/lib/blog";
import type { BlogPost } from "@/lib/db/types";

interface BlogPostContentProps {
  post: BlogPost;
  relatedPosts: BlogPost[];
}

export function BlogPostContent({ post, relatedPosts }: BlogPostContentProps) {
  const videoEmbed = youtubeEmbedUrl(post.video_url);

  return (
    <article className="bg-black text-white">
      {/* Hero */}
      <header
        className={`vt-grain relative -mt-20 flex w-full flex-col justify-end overflow-hidden bg-black ${
          post.image_url ? "min-h-[80svh]" : "pb-16 pt-40 md:pb-20 md:pt-48"
        }`}
      >
        {post.image_url && (
          <>
            <Image referrerPolicy="no-referrer" src={post.image_url} alt={post.title} fill priority sizes="100vw" className="object-cover" />
            <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-black via-black/50 to-black/20" />
          </>
        )}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_left_bottom,rgba(212,175,55,0.14),transparent_50%)]"
        />

        <div className={`container mx-auto px-4 ${post.image_url ? "pb-12 pt-40 md:pb-16" : ""}`}>
          <Link
            href="/blog"
            className="vt-fade-up mb-8 inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.25em] text-white/70 transition-colors hover:text-gold"
          >
            ← All posts
          </Link>
          {post.category && (
            <p
              className="vt-fade-up mb-5 flex items-center gap-4 text-xs font-semibold uppercase tracking-[0.35em] text-gold"
              style={{ ["--vt-delay" as string]: "50ms" }}
            >
              <span aria-hidden="true" className="h-px w-10 bg-gold/70" />
              {post.category}
            </p>
          )}
          <h1 className="max-w-5xl font-display leading-[0.9]">
            <span className="block overflow-hidden pb-[0.04em]">
              <span
                className="vt-rise vt-glow text-6xl tracking-wide sm:text-7xl lg:text-8xl"
                style={{ ["--vt-delay" as string]: "100ms" }}
              >
                {post.title}
              </span>
            </span>
          </h1>
          <p
            className="vt-fade-up mt-6 text-xs uppercase tracking-[0.2em] text-white/60"
            style={{ ["--vt-delay" as string]: "250ms" }}
          >
            {formatPostDate(post)} · By {post.author}
          </p>
        </div>
      </header>

      <div className="container mx-auto px-4 py-16 md:py-24">
        <div className="grid grid-cols-1 gap-16 lg:grid-cols-3">
          {/* Main Content */}
          <div className="lg:col-span-2">
            {post.excerpt && (
              <p className="mb-10 border-l-2 border-gold pl-6 text-xl leading-relaxed text-white/85 md:text-2xl">{post.excerpt}</p>
            )}

            <div>
              <BlogBody content={post.content} />
            </div>

            {videoEmbed && (
              <div className="relative mt-10 aspect-video overflow-hidden rounded-sm">
                <iframe
                  src={videoEmbed}
                  title={post.title}
                  className="absolute inset-0 h-full w-full"
                  allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                  loading="lazy"
                />
              </div>
            )}
            {post.video_url && !videoEmbed && (
              <p className="mt-6">
                <a href={post.video_url} target="_blank" rel="noopener noreferrer" className="font-medium text-gold hover:underline">
                  Watch the video →
                </a>
              </p>
            )}

            {post.tags.length > 0 && (
              <ul className="mt-12 flex flex-wrap gap-2">
                {post.tags.map((tag) => (
                  <li
                    key={tag}
                    className="rounded-full border border-white/20 px-4 py-2 text-xs font-semibold uppercase tracking-wider text-white/80"
                  >
                    {tag.replace(/-/g, " ")}
                  </li>
                ))}
              </ul>
            )}

            <div className="mt-12">
              <ShareButtons title={post.title} />
            </div>

            <div className="mt-12">
              <NewsletterForm />
            </div>
          </div>

          {/* Sidebar */}
          <aside>
            <div className="lg:sticky lg:top-28">
              {relatedPosts.length > 0 && (
                <div className="mb-10">
                  <h2 className="mb-6 text-xs font-semibold uppercase tracking-[0.3em] text-gold">More from the blog</h2>
                  <ul className="border-b border-white/10">
                    {relatedPosts.map((relatedPost) => (
                      <li key={relatedPost.id} className="border-t border-white/10">
                        <Link href={blogPostHref(relatedPost)} className="group flex items-start gap-4 py-5">
                          {relatedPost.image_url && (
                            <div className="relative h-20 w-20 flex-shrink-0 overflow-hidden rounded-sm bg-charcoal">
                              <Image
                                referrerPolicy="no-referrer"
                                src={relatedPost.image_url}
                                alt=""
                                fill
                                sizes="80px"
                                className="object-cover grayscale-[30%] transition group-hover:grayscale-0"
                              />
                            </div>
                          )}
                          <div>
                            <h3 className="line-clamp-2 font-display text-2xl leading-tight tracking-wide text-white transition-colors group-hover:text-gold">
                              {relatedPost.title}
                            </h3>
                            <p className="mt-1 text-xs uppercase tracking-wider text-white/45">{formatPostDate(relatedPost)}</p>
                          </div>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <Link href="/blog" className="text-sm font-semibold uppercase tracking-wider text-gold hover:underline">
                ← All posts
              </Link>
            </div>
          </aside>
        </div>
      </div>
    </article>
  );
}
