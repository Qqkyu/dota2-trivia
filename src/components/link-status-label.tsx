"use client";

import { useLinkStatus } from "next/link";
import type { ReactNode } from "react";

export function LinkStatusLabel({ children, pending }: { children: ReactNode; pending: ReactNode }) {
  const { pending: isPending } = useLinkStatus();
  return (
    <span data-link-pending={isPending ? "true" : "false"} aria-busy={isPending || undefined}>
      {isPending ? pending : children}
    </span>
  );
}
