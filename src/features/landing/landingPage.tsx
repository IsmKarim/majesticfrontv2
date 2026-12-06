import { Box, Button, Flex, Stack, Text } from "@chakra-ui/react";
import NextLink from "next/link";
import { getTranslations } from "next-intl/server";

import Breadcrumbs, { localizedPath } from "@/components/seo/breadcrumbs";
import { cityName } from "@/config/propertyOptions";
import PropertyGrid from "@/features/properties/components/PropertyGrid";
import { buildPropertyHref, buildPropertyQuery } from "@/features/properties/property.query";
import { getLatestProperties, getProperties, orEmpty } from "@/services/properties.service";
import { LANDING_PAGES, type LandingIntent } from "./landing.config";

/** How many listings the page shows before sending the visitor to the full search. */
const SHOWN = 9;

const outline = {
    variant: "outline",
    borderColor: "secondary.500",
    color: "secondary.400",
    borderRadius: 0,
    _hover: { bg: "secondary.500", color: "brand.900" },
} as const;

/**
 * "Immobilier à vendre à Kénitra": a few words on the place, what is on the
 * market there now, and the way on to the full search and to the other areas.
 */
export default async function LandingPage({ intent, city, locale }: { intent: LandingIntent; city: string; locale: string }) {
    const t = await getTranslations("landing");
    const tNav = await getTranslations("nav");
    const tc = await getTranslations("common");

    const name = cityName(city);
    const search = { transactionType: intent, city } as const;
    const href = (path: string) => localizedPath(locale, path);

    const { items, total } = await getProperties(buildPropertyQuery({ ...search, pageSize: SHOWN }), locale);
    // Nothing here yet: show what the agency does have rather than an empty page.
    const latest = total === 0 ? await orEmpty(getLatestProperties(locale, 6), "latest listings") : [];

    const others = LANDING_PAGES.filter((p) => !(p.intent === intent && p.city === city));

    return (
        <Box bg="brand.700" color="white">
            <Box pt={{ base: "152px", md: "176px" }} pb={{ base: 10, md: 14 }} px={{ base: 4, md: 10, xl: 20 }} bg="brand.600">
                <Breadcrumbs
                    locale={locale}
                    label={tc("breadcrumb")}
                    items={[
                        { label: tNav("home"), href: "/" },
                        { label: t("intent", { intent }), href: buildPropertyHref({ transactionType: intent }) },
                        { label: name },
                    ]}
                />
                <Text as="h1" fontSize={{ base: "3xl", md: "4xl", lg: "5xl" }} fontWeight="600" mt={5} mb={5}>
                    {t("title", { intent, city: name })}
                </Text>
                <Stack gap={3} maxW="820px" color="secondary.300" lineHeight="tall" fontSize={{ base: "sm", md: "md" }}>
                    <Text>{t(`cities.${city}`)}</Text>
                    <Text>{t("intentIntro", { intent, city: name })}</Text>
                </Stack>
            </Box>

            {total > 0 ? (
                <>
                    <PropertyGrid properties={items} />
                    {total > items.length && (
                        <Flex justify="center" pb={12}>
                            <Button asChild {...outline} px={8} minH="48px">
                                <NextLink href={href(buildPropertyHref(search))}>{t("seeAll", { intent, city: name })}</NextLink>
                            </Button>
                        </Flex>
                    )}
                </>
            ) : (
                <>
                    <Stack align="center" textAlign="center" gap={4} py={{ base: 12, md: 16 }} px={6} maxW="640px" mx="auto">
                        <Text as="h2" fontSize={{ base: "xl", md: "2xl" }} color="secondary.400">
                            {t("emptyTitle")}
                        </Text>
                        <Text color="secondary.300" fontSize="sm" lineHeight="tall">
                            {t("emptyBody", { city: name })}
                        </Text>
                    </Stack>
                    {latest.length > 0 && (
                        <Box>
                            <Text as="h2" fontSize={{ base: "xl", md: "2xl" }} fontWeight="600" px={{ base: 4, md: 10, xl: 20 }}>
                                {t("latestTitle")}
                            </Text>
                            <PropertyGrid properties={latest} />
                        </Box>
                    )}
                </>
            )}

            <Box px={{ base: 4, md: 10, xl: 20 }} pb={{ base: 12, md: 16 }}>
                <Flex gap={3} wrap="wrap" mb={10}>
                    <Button asChild bg="secondary.500" color="brand.900" borderRadius={0} _hover={{ bg: "secondary.400" }}>
                        <NextLink href={href("/rdv")}>{t("bookCta")}</NextLink>
                    </Button>
                    <Button asChild {...outline}>
                        <NextLink href={href("/contact")}>{t("contactCta")}</NextLink>
                    </Button>
                </Flex>

                <Text as="h2" fontSize="xs" textTransform="uppercase" letterSpacing="widest" fontWeight="600" color="secondary.400" mb={4}>
                    {t("otherTitle")}
                </Text>
                <Flex as="ul" gap={3} wrap="wrap" listStyleType="none">
                    {others.map((p) => (
                        <Box as="li" key={p.path}>
                            <Text
                                asChild
                                display="inline-block"
                                border="1px solid"
                                borderColor="whiteAlpha.300"
                                px={4}
                                py={2}
                                fontSize="sm"
                                _hover={{ borderColor: "secondary.500", color: "secondary.400" }}
                            >
                                <NextLink href={href(p.path)}>{t("link", { intent: p.intent, city: cityName(p.city) })}</NextLink>
                            </Text>
                        </Box>
                    ))}
                </Flex>
            </Box>
        </Box>
    );
}

