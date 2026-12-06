"use client";

import type { ReactNode } from "react";
import { useLocale } from "next-intl";

/**
 * Shows the child rendered for the visitor's locale. For server files that get
 * no `params` (not-found): the locale is only known here, from the provider.
 */
export default function LocaleSlot({ slots }: { slots: Record<string, ReactNode> }) {
    return <>{slots[useLocale()] ?? null}</>;
}
