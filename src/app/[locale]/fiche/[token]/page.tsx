import { Suspense } from "react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import ClientFormPage from "@/features/clientForm/clientFormPage";
import { locales } from "@/i18n/locales";

type Params = Promise<{ locale: string; token: string }>;

/**
 * `{websiteUrl}/fiche/{token}` — the link an agent sends a client from the
 * NovaHousing back office (docs/API.md, "Client forms (public)").
 *
 * A private, single-use page: never indexed, and the token is never sent to
 * our server's data layer — the form loads and submits from the browser.
 */
export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "clientForm" });
    return {
        title: t("metaTitle"),
        robots: { index: false, follow: false },
        // The token is a credential: keep it out of the Referer sent to other origins.
        referrer: "no-referrer",
    };
}

/**
 * Under Cache Components a dynamic route must prerender a static shell, and the
 * layout's locale switcher reads the pathname. One placeholder token gives it
 * one; real tokens are never known ahead and render on request.
 */
export function generateStaticParams() {
    return locales.map((locale) => ({ locale, token: "_" }));
}

/** `params` is request-time data, so it is read inside the Suspense boundary. */
async function Form({ params }: { params: Params }) {
    const { locale, token } = await params;
    setRequestLocale(locale);
    return <ClientFormPage token={token} />;
}

export default function Page({ params }: { params: Params }) {
    return (
        <Suspense>
            <Form params={params} />
        </Suspense>
    );
}
