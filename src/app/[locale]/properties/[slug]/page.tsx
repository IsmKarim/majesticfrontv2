import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Box, Flex, Grid, GridItem, Text, VStack } from "@chakra-ui/react";

import Breadcrumbs, { localizedPath } from "@/components/seo/breadcrumbs";
import JsonLd from "@/components/seo/jsonLd";
import Iconify from "@/components/ui/iconify";
import { landingPathFor } from "@/features/landing/landing.config";
import { PROPERTYICONS } from "@/config/propertyIcons";
import { siteConfig } from "@/config/site";
import { defaultLocale, locales, type Locale } from "@/i18n/locales";
import PropertyDetails from "@/features/properties/components/propertyDetails/propertyDetails";
import PropertyFeatures from "@/features/properties/components/propertyDetails/propertyFeatures";
import PropertyLocation from "@/features/properties/components/propertyDetails/propertyLocation";
import PropertyMortgage from "@/features/properties/components/propertyDetails/propertyMortgage";
import PriceCard from "@/features/properties/components/propertyDetails/propertyPriceCard";
import PropertyViewBeacon from "@/features/properties/components/propertyDetails/propertyViewBeacon";
import PropertyGallery from "@/features/property-gallery/property-gallery";
import { getPropertyBySlug, getPropertySlugs } from "@/services/properties.service";
import type { Property } from "@/types/property.type";

type Params = Promise<{ locale: string; slug: string }>;

/**
 * Supplying sample params keeps this route prerenderable under Cache Components —
 * without it `params` counts as request-time data. `dynamicParams` stays at its
 * default `true`, so listings added after a build still render on demand.
 *
 * Cache Components refuses an empty list, so an agency with nothing live yet
 * still yields one placeholder slug — it prerenders the not-found page.
 */
export async function generateStaticParams() {
    const slugs = await getPropertySlugs();
    const params = slugs.length ? slugs : ["_"];
    return locales.flatMap((locale) => params.map((slug) => ({ locale, slug })));
}

/** Catalogue photos are absolute URLs; only the local placeholder needs the origin. */
const absoluteUrl = (url: string) => (/^https?:\/\//i.test(url) ? url : `${siteConfig.url}${url}`);

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    const { locale, slug } = await params;
    const t = await getTranslations({ locale, namespace: "errors" });
    const property = await getPropertyBySlug(slug, locale);

    if (!property) return { title: t("propertyNotFound"), robots: { index: false, follow: false } };

    // The default locale is served unprefixed; other locales must carry it.
    const path = `/properties/${property.slug}`;
    const prefixed = (l: string) => (l === defaultLocale ? path : `/${l}${path}`);
    const canonical = prefixed(locale);
    const description = property.description.slice(0, 300);

    return {
        title: property.title,
        description,
        alternates: {
            canonical,
            languages: Object.fromEntries(locales.map((l: Locale) => [l, prefixed(l)])),
        },
        openGraph: {
            type: "website",
            url: canonical,
            title: property.title,
            description,
            images: [{ url: absoluteUrl(property.coverImage.url), width: 1200, height: 630, alt: property.coverImage.alt ?? property.title }],
        },
        twitter: {
            card: "summary_large_image",
            title: property.title,
            description,
            images: [absoluteUrl(property.coverImage.url)],
        },
        // Keep sold/rented listings out of the index while their URL stays alive.
        robots: property.listingStatus === "Available" ? undefined : { index: false, follow: true },
    };
}

function PropertyJsonLd({ property, locale }: { property: Property; locale: string }) {
    const hasPoint = property.latitude != null && property.longitude != null;
    const schema = {
        "@context": "https://schema.org",
        "@type": "RealEstateListing",
        name: property.title,
        description: property.description,
        url: `${siteConfig.url}${localizedPath(locale, `/properties/${property.slug}`)}`,
        image: (property.images?.length ? property.images : [property.coverImage]).slice(0, 6).map((img) => absoluteUrl(img.url)),
        // The catalogue has no creation date; publication is the listing date.
        ...(property.createdAt ? { datePosted: property.createdAt } : {}),
        // The public point only: the centre of the area the map shows, never the building.
        ...(hasPoint
            ? { geo: { "@type": "GeoCoordinates", latitude: property.latitude, longitude: property.longitude } }
            : {}),
        provider: { "@id": `${siteConfig.url}/#agency` },
        numberOfRooms: property.bedrooms,
        numberOfBathroomsTotal: property.bathrooms,
        floorSize: { "@type": "QuantitativeValue", value: property.totalArea, unitCode: "MTK" },
        address: {
            "@type": "PostalAddress",
            addressLocality: property.city,
            addressRegion: property.neighborhood,
            addressCountry: "MA",
        },
        offers: {
            "@type": "Offer",
            price: property.price,
            priceCurrency: property.currency || "MAD",
            availability:
                property.listingStatus === "Available"
                    ? "https://schema.org/InStock"
                    : "https://schema.org/SoldOut",
        },
    };

    return <JsonLd data={schema} />;
}

const Attribute = ({ icon, label, value }: { icon: string; label: string; value?: string }) => {
    // A missing value means the attribute does not apply to this listing —
    // show nothing rather than a bare, numberless label.
    if (value === undefined) return null;

    return (
    <VStack gap={1} align="center" minW="fit-content">
        <Iconify icon={icon} boxSize={6} color="secondary.300" />
        <Text
            fontSize="2xs"
            fontWeight="600"
            letterSpacing="0.15em"
            textTransform="uppercase"
            color="secondary.300"
        >
            {`${value} ${label}`}
        </Text>
    </VStack>
    );
};

export default async function PropertyPage({ params }: { params: Params }) {
    const { locale, slug } = await params;
    setRequestLocale(locale);
    const t = await getTranslations("properties.detail");
    const tNav = await getTranslations("nav");
    const tc = await getTranslations("common");
    const tLanding = await getTranslations("landing");

    const property = await getPropertyBySlug(slug, locale);
    if (!property) notFound();

    // Home › Properties › "Location à Kénitra" (when the place has a page) › this one.
    const landing = landingPathFor(property.transactionType, property.city);
    const crumbs = [
        { label: tNav("home"), href: "/" },
        { label: tNav("properties"), href: "/properties" },
        ...(landing
            ? [{ label: tLanding("link", { intent: property.transactionType.toLowerCase(), city: property.city }), href: landing }]
            : []),
        { label: property.title },
    ];
    const place = [property.neighborhood, property.city].filter(Boolean).join(", ");

    // Listings may carry only a cover photo; the gallery still needs one slide.
    // The provider leaves intrinsic dimensions null, so fall back to a 3:2 frame
    // — the lightbox only uses these to compute an aspect ratio.
    const galleryImages = (property.images?.length ? property.images : [property.coverImage]).map(
        (img, index) => ({
            // Ids repeat across some payloads; the index keeps React keys unique.
            id: `${img.id}-${index}`,
            src: img.url,
            alt: img.alt || property.title,
            width: img.width ?? 1080,
            height: img.height ?? 720,
        }),
    );

    return (
        <Box pt={{ base: "144px", md: "160px" }} bg="brand.700" minH="100vh">
            <PropertyJsonLd property={property} locale={locale} />

            <Box px={{ base: 4, md: 10, xl: 20 }} pt={2}>
                <Breadcrumbs items={crumbs} locale={locale} label={tc("breadcrumb")} />
                <Text as="h1" fontSize={{ base: "2xl", md: "4xl" }} fontWeight="600" color="white" mt={4}>
                    {property.title}
                </Text>
                {place && (
                    <Text color="secondary.300" fontSize={{ base: "sm", md: "md" }} mt={1}>
                        {place}
                    </Text>
                )}
            </Box>
            <PropertyViewBeacon slug={property.slug} listingId={property.listingId} />

            <Box
                borderBottom="1px solid"
                borderColor="secondary.800"
                px={{ base: 4, md: 10, xl: 20 }}
                py={6}
            >
                <PropertyGallery
                    propertyId={property.id}
                    propertyName={property.title}
                    images={galleryImages}
                />
                <Flex
                    pt={6}
                    gap={{ base: 6, md: 10 }}
                    justify={{ base: "flex-start", md: "flex-start" }}
                    overflowX="auto"
                    pb={1}
                    css={{ "&::-webkit-scrollbar": { display: "none" } }}
                >
                    <Attribute icon={PROPERTYICONS["bedrooms"]} label={t("bedrooms")} value={property.bedrooms?.toString()} />
                    <Attribute icon={PROPERTYICONS["bathrooms"]} label={t("bathrooms")} value={property.bathrooms?.toString()} />
                    <Attribute icon={PROPERTYICONS["totalArea"]} label={t("squareMeters")} value={property.totalArea?.toString()} />
                    <Attribute icon={PROPERTYICONS["parkingSpaces"]} label={t("parking")} value={property.parkingSpaces?.toString()} />
                </Flex>
            </Box>

            <Box px={{ base: 4, md: 10, xl: 20 }} py={{ base: 10, md: 16 }}>
                <Grid
                    templateColumns={{ base: "1fr", lg: "1fr 380px" }}
                    gap={{ base: 10, lg: 16 }}
                    alignItems="flex-start"
                >
                    <GridItem>
                        <PropertyDetails {...property} />

                        <Box my={12}>
                            <VStack align="flex-start" gap={5}>
                                <Text fontSize="sm" color="secondary.300" lineHeight="tall">
                                    {property.description}
                                </Text>
                            </VStack>
                        </Box>

                        <PropertyFeatures property={property} />

                        <PropertyLocation property={property} />

                        {property.transactionType === "Sale" && (
                            <Box mt={10}>
                                <PropertyMortgage price={property.price} />
                            </Box>
                        )}
                    </GridItem>

                    <GridItem>
                        <PriceCard
                            title={property.title}
                            slug={property.slug}
                            propertyRef={property.propertyRef}
                            price={property.price}
                            currency={property.currency}
                            isPriceOnRequest={property.isPriceOnRequest}
                        />
                    </GridItem>
                </Grid>
            </Box>
        </Box>
    );
}
