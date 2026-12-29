import type { ReactNode } from "react";

export function Container({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`mx-auto w-full max-w-6xl px-4 sm:px-6 ${className}`}>{children}</div>;
}

export function isExternal(href: string): boolean {
  return /^https?:\/\//.test(href);
}

export const textLink =
  "rounded-sm font-medium text-content underline decoration-accent decoration-2 underline-offset-4 hover:decoration-accent-hover";
