/**
 * Two arrows apart: "seen larger", on View picture. Drawn here, not taken
 * from the icon font, as Material's open_in_full draws it (Apache 2.0).
 */
export function ExpandMark({ className }: { className?: string }) {
  return (
    <svg
      className={className === undefined ? "expand-mark" : `expand-mark ${className}`}
      viewBox="0 0 24 24"
      width="18"
      height="18"
      aria-hidden="true"
      focusable="false"
    >
      <path fill="currentColor" d="M3 21v-7h2v3.6L17.6 5H14V3h7v7h-2V6.4L6.4 19H10v2z" />
    </svg>
  );
}
