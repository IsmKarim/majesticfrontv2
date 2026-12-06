import { Box, Flex, Text } from "@chakra-ui/react";
import NextLink from "next/link";

import { siteConfig } from "@/config/site";
import { defaultLocale } from "@/i18n/locales";
import JsonLd from "./jsonLd";

export interface Crumb {
    label: string;
    /** Site path without the locale ("/vente/kenitra"). Absent on the current page. */
    href?: string;
}

/** The default locale is served unprefixed; every other one carries its prefix. */
export function localizedPath(locale: string, path: string): string {
    return locale === defaultLocale ? path || "/" : `/${locale}${path === "/" ? "" : path}`;
}

/**
 * The trail above a page's title, and the same trail as `BreadcrumbList`
 * structured data so search results can show it in place of the raw URL.
 */
export default function Breadcrumbs({ items, locale, label }: { items: Crumb[]; locale: string; label: string }) {
    const schema = {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        itemListElement: items.map((item, index) => ({
            "@type": "ListItem",
            position: index + 1,
            name: item.label,
            ...(item.href ? { item: `${siteConfig.url}${localizedPath(locale, item.href)}` } : {}),
        })),
    };

    return (
        <Box as="nav" aria-label={label}>
            <JsonLd data={schema} />
            <Flex as="ol" wrap="wrap" gap={2} fontSize="xs" color="secondary.300" listStyleType="none">
                {items.map((item, index) => {
                    const last = index === items.length - 1;
                    return (
                        <Flex as="li" key={index} gap={2} align="center">
                            {item.href && !last ? (
                                <Text asChild _hover={{ color: "secondary.400" }}>
                                    <NextLink href={localizedPath(locale, item.href)}>{item.label}</NextLink>
                                </Text>
                            ) : (
                                <Text color="whiteAlpha.800" aria-current={last ? "page" : undefined}>
                                    {item.label}
                                </Text>
                            )}
                            {!last && <Text aria-hidden>›</Text>}
                        </Flex>
                    );
                })}
            </Flex>
        </Box>
    );
}
