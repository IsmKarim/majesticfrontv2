import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { LANDING_CITIES, LANDING_SEGMENTS } from "@/features/landing/landing.config";
import LandingPage from "@/features/landing/landingPage";
import { landingMetadata } from "@/features/landing/landingMetadata";
import { locales } from "@/i18n/locales";

type Params = Promise<{ locale: string; city: string }>;

const INTENT = LANDING_SEGMENTS.location;

/** One page per place the agency works in; any other city is a 404. */
export function generateStaticParams() {
    return locales.flatMap((locale) => LANDING_CITIES.map((city) => ({ locale, city })));
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    const { locale, city } = await params;
    return landingMetadata(INTENT, city, locale);
}

export default async function Page({ params }: { params: Params }) {
    const { locale, city } = await params;
    setRequestLocale(locale);
    if (!LANDING_CITIES.includes(city)) notFound();

    return <LandingPage intent={INTENT} city={city} locale={locale} />;
}
