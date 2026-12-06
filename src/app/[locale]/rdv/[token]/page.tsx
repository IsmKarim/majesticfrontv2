import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import ManageBooking from "@/features/booking/manageBooking";
import { locales } from "@/i18n/locales";

type Params = Promise<{ locale: string; token: string }>;

/**
 * `{websiteUrl}/rdv/{manageToken}` — the link in a booking's confirmation
 * email (docs/API.md, "Booking (public)"). Private: never indexed, and the
 * token never reaches our server's data layer.
 */
export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "booking" });
    return {
        title: t("manageTitle"),
        robots: { index: false, follow: false },
        // The token is a credential: keep it out of the Referer sent to other origins.
        referrer: "no-referrer",
    };
}

/** One placeholder token gives Cache Components a shell; real ones render on request. */
export function generateStaticParams() {
    return locales.map((locale) => ({ locale, token: "_" }));
}

/** `params` is request-time data, so it is read inside the Suspense boundary. */
async function Manage({ params }: { params: Params }) {
    const { locale, token } = await params;
    setRequestLocale(locale);
    return <ManageBooking token={token} />;
}

export default function Page({ params }: { params: Params }) {
    return (
        <Suspense>
            <Manage params={params} />
        </Suspense>
    );
}
