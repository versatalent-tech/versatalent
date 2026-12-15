# Cinematic motion and structure (reference: dg-cinema.com)

Goal: give the public VersaTalent site the motion and page structure of
dg-cinema.com, in VersaTalent's own brand (black, gold #D4AF37, Bebas Neue
headlines) and with its own words and photos. Nothing is copied from the
reference: not its text, images, logo or code.

## What the reference does

Structure (one long home page):

1. Preloader: vertical stripes that wipe away to reveal the page
2. Fixed header: bracketed logo, centred menu, "Get in touch" with a dot
3. Fixed viewfinder frame: corner brackets, language bottom-left, a live clock bottom-right
4. Hero: huge wide headline, a moving strip of photos, short tagline, a counter
5. Philosophy: big headline, a fanned stack of photos, numbered points 01 to 03
6. Featured project: label, title, pill button, image with receding frames
7. Statement: centred large text, key words in the accent colour, revealed on scroll
8. Join us: headline, pill button, large photo
9. Services: three bordered cards with icons
10. Contact: two columns, big headline left, form right
11. Minimal footer with socials

Feel: near-black background with film grain, one accent colour, uppercase
small text, pill buttons, glowing white headlines, Lenis smooth scrolling.

## Mapping onto VersaTalent

| Reference | VersaTalent |
|---|---|
| Red accent | Gold `#D4AF37` |
| Benzin Bold | Bebas Neue (brand headline font), loaded site-wide as `font-display` |
| Preloader stripes | Gold/black stripes, home only, once per browser tab, 1.1 s, skipped with reduced motion |
| Viewfinder frame | Home only: corner brackets, "Leeds · UK" bottom-left, live UK time bottom-right; hidden on phones |
| Hero + photo strip | "VersaTalent" headline, a looping strip of roster photos (already in `/public`), the existing tagline and both buttons |
| Philosophy | "Where talent meets opportunity": fanned photo stack + 01 Discover, 02 Develop, 03 Represent (from Our Story) |
| Featured project | Upcoming events and Featured talents (existing, data-driven) |
| Statement | "Our roster shapes culture across music, fashion, film, sport and food", words lighting up with scroll |
| Join us | "Join the roster" + pill button + large photo opening up (clip-path) on scroll |
| Services | Industries Covered, six bordered cards with line icons instead of emoji |
| Contact | "Let's talk": headline left, the two routes (brands / talent) right, linking to /contact and /join |
| Footer | Same links, dark and minimal |

Kept on the home page: Creative promo (while switched on), Instagram posts,
FAQ. Removed as duplicates of the new closing section: `CTASection` and the
gold "Ready to Get Started?" band (both only linked to /contact and /join).

## Motion system (no new dependencies)

Weighting (design-motion-principles): marketing site, Jakub primary
(production polish), Jhey secondary (expressive moments in the hero and
statement only).

- `Reveal`: opacity + 16px rise + 6px blur to sharp, 700 ms,
  `cubic-bezier(0.22, 1, 0.36, 1)`, staggered children; IntersectionObserver.
  Elements already on screen when the page loads are shown at once.
- `AutoReveal` in `MainLayout`: the same reveal for `h1`/`h2` and
  `[data-reveal]` in `<main>`, so every public page gets the motion without
  editing each page. Never on `/admin`, `/portal`, `/staff` (they don't use
  `MainLayout`).
- `useScrollProgress`: one rAF-throttled scroll listener (Lenis drives
  native scroll) giving 0..1 for an element; used by the statement and the
  Join photo.
- Photo strip: CSS `transform` marquee, pauses on hover/focus.
- Only `transform`, `opacity`, `filter`, `clip-path` are animated.
- `prefers-reduced-motion: reduce`: no preloader, no marquee movement,
  no reveals (content shown as is), statement fully lit, photo fully open.
- No looping attention-seeking motion (the gold dot on "Get in touch" is static).

## Shared header and footer

Dark glass header on every public page (logo with viewfinder brackets,
centred menu, "Get in touch" pill with a gold dot); full-screen dark menu on
phones with staggered links. Menu labels, links and the `Global` navigation
name stay the same (e2e tests and the Creative link rely on them). Footer:
dark, same links and contact details.

## Not changing

Admin, talent portal, staff tools, Creative's own pages (they keep their
sub-brand; they sit inside the same header/footer), data, APIs, forms.

## Checks

- Type check, lint, unit tests
- Browser: home on desktop, laptop, phone; reduced motion; other public
  pages (talents, events, join, contact, for-brands, membership, creative)
- The Creative e2e that opens `/` and finds the `Creative` menu link
- Nothing is committed or deployed without the user's OK

## As built (15 Dec 2026)

- `src/components/motion/`: `AutoReveal` (in `MainLayout`; IntersectionObserver
  plus a scroll backstop so a jump past content never leaves it hidden),
  `useScrollVar` (writes `--p` 0..1, no React re-renders), `useReducedMotion`.
- `src/components/home/cinematic/`: `Preloader`, `Viewfinder`, `Hero`,
  `Philosophy`, `Statement`, `JoinSection`, `Industries`, `HomeFAQ`,
  `Closing`, `SectionHeading` (+ `pillClass`), `photos.ts`.
- Restyled for the dark home: `UpcomingEvents`, `FeaturedTalents`, the
  home variant of `InstagramSection`.
- Header is exactly 80px (`h-20`), matching `MainLayout`'s `pt-20`; the
  Creative layout's `pt-9` workaround is gone.
- Footer is dark everywhere it's used, including the admin pages that use
  `SimpleMainLayout` (their header is unchanged).
- Bebas Neue is loaded site-wide as `font-display`; body text stays Inter.
- `<html>` has `suppressHydrationWarning` because the preloader script adds
  `vt-intro-seen` before React loads.
- `CTASection` is no longer used (its two routes are in `Closing`).
