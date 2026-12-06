import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import BookingFlow from "@/features/booking/bookingFlow";

type Params = Promise<{ locale: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "booking" });
    return { title: t("metaTitle"), description: t("metaDescription") };
}

/**
 * The public "prise de rendez-vous" (docs/API.md, "Booking (public)"). The
 * agents and their free times load in the browser: they change by the minute
 * and the API rate limits per visitor IP.
 */
export default async function BookingPage({ params }: { params: Params }) {
    const { locale } = await params;
    setRequestLocale(locale);
    return <BookingFlow />;
}
