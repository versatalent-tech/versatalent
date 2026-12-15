const STRIPES = 5;

/**
 * Opening wipe on the home page: gold and black stripes slide away, once per
 * browser tab. Pure CSS, so it never holds the page up; it doesn't catch
 * clicks, and it is skipped entirely with reduced motion (see globals.css).
 * The inline script runs before the stripes paint, so a return visit in the
 * same tab never flashes them.
 */
export function Preloader() {
  const script = `try{if(sessionStorage.getItem('vt-intro'))document.documentElement.classList.add('vt-intro-seen');else sessionStorage.setItem('vt-intro','1')}catch(e){}`;
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: script }} />
      <div aria-hidden="true" className="vt-preloader pointer-events-none fixed inset-0 z-[60] flex">
        {Array.from({ length: STRIPES }, (_, i) => (
          <div
            key={i}
            className={`vt-stripe h-full flex-1 ${i % 2 === 0 ? "bg-gold" : "bg-[#0a0a0b]"}`}
            style={{ ["--vt-delay" as string]: `${350 + i * 90}ms` }}
          />
        ))}
        <div className="vt-preloader-mark absolute inset-0 flex items-center justify-center">
          <span className="relative px-4 py-2 font-display text-2xl tracking-[0.3em] text-white">
            <span className="absolute left-0 top-0 h-2.5 w-2.5 border-l border-t border-white/70" />
            <span className="absolute bottom-0 right-0 h-2.5 w-2.5 border-b border-r border-white/70" />
            VT
          </span>
        </div>
      </div>
    </>
  );
}
