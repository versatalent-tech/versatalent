/** Camera-viewfinder corners around a box (decorative) */
export function FrameCorners({ className = "border-white/60", size = "h-2.5 w-2.5" }: { className?: string; size?: string }) {
  const c = `pointer-events-none absolute ${size} ${className}`;
  return (
    <span aria-hidden="true">
      <span className={`${c} left-0 top-0 border-l border-t`} />
      <span className={`${c} right-0 top-0 border-r border-t`} />
      <span className={`${c} bottom-0 left-0 border-b border-l`} />
      <span className={`${c} bottom-0 right-0 border-b border-r`} />
    </span>
  );
}
