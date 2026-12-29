import type { SVGProps } from "react";

/** The window itself: the projects, Main in the middle, and what it covers beside it. */
export function WindowMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinejoin="round"
      xmlns="http://www.w3.org/2000/svg"
      {...props}
    >
      <rect x="2" y="4" width="20" height="16" rx="4" />
      <path d="M8 4v16M16 4v16" />
      <path d="M9 5h6v14H9z" fill="currentColor" stroke="none" />
    </svg>
  );
}
