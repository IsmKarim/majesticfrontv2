import { Box, Button, Text, VStack } from "@chakra-ui/react";
import NextLink from "next/link";
import { getTranslations } from "next-intl/server";

import PropertyGrid from "@/features/properties/components/PropertyGrid";
import { locales } from "@/i18n/locales";
import { getLatestProperties, orEmpty } from "@/services/properties.service";
import LocaleSlot from "./localeSlot";

/**
 * A listing that was sold, let or withdrawn. Still a 404 — the page is gone and
 * search engines should drop it — but a visitor arriving from an old link or a
 * search result lands on what is on the market now, not on a dead end.
 *
 * This file gets no `params`, and must never ask next-intl for "the current
 * locale" (`getLocale()`, `getTranslations("ns")`, `useTranslations`): Next
 * renders it alongside every property page, before the page has named its
 * locale, so next-intl would read the request headers — and under Cache
 * Components that fails the build of the whole route ("uncached or runtime
 * data during prerendering"). So each locale is rendered with its locale
 * passed explicitly, and `LocaleSlot` shows the visitor's.
 */
export default function PropertyNotFound() {
    return (
        <LocaleSlot slots={Object.fromEntries(locales.map((locale) => [locale, <Gone key={locale} locale={locale} />]))} />
    );
}

async function Gone({ locale }: { locale: string }) {
    const t = await getTranslations({ locale, namespace: "errors" });
    const tc = await getTranslations({ locale, namespace: "common" });
    const latest = await orEmpty(getLatestProperties(locale, 6), "latest listings");

    return (
        <Box bg="brand.700" pt={{ base: "168px", md: "200px" }}>
            <VStack gap={5} textAlign="center" maxW="560px" mx="auto" px={6} pb={{ base: 6, md: 10 }}>
                <Text color="secondary.500" fontSize="sm" letterSpacing="widest" textTransform="uppercase">
                    {t("propertyGoneEyebrow")}
                </Text>
                <Text as="h1" fontSize={{ base: "2xl", md: "3xl" }} color="white" fontWeight="600">
                    {t("propertyGoneTitle")}
                </Text>
                <Text color="secondary.300" fontSize="sm" lineHeight="tall">
                    {t("propertyGoneBody")}
                </Text>
                <Button
                    asChild
                    variant="outline"
                    borderColor="secondary.500"
                    color="secondary.400"
                    borderRadius={0}
                    px={8}
                    minH="48px"
                    fontSize="sm"
                    textTransform="uppercase"
                    letterSpacing="widest"
                    _hover={{ bg: "secondary.500", color: "brand.900" }}
                >
                    <NextLink href="/properties">{tc("seeAll")}</NextLink>
                </Button>
            </VStack>

            {latest.length > 0 && (
                <Box color="white">
                    <Text as="h2" fontSize={{ base: "xl", md: "2xl" }} fontWeight="600" px={{ base: 4, md: 10 }}>
                        {t("similarTitle")}
                    </Text>
                    <PropertyGrid properties={latest} />
                </Box>
            )}
        </Box>
    );
}
