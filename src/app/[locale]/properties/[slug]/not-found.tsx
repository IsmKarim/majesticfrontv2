import { Box, Button, Text, VStack } from "@chakra-ui/react";
import NextLink from "next/link";
import { getLocale, getTranslations } from "next-intl/server";

import PropertyGrid from "@/features/properties/components/PropertyGrid";
import { getLatestProperties, orEmpty } from "@/services/properties.service";

/**
 * A listing that was sold, let or withdrawn. Still a 404 — the page is gone and
 * search engines should drop it — but a visitor arriving from an old link or a
 * search result lands on what is on the market now, not on a dead end.
 */
export default async function PropertyNotFound() {
    const t = await getTranslations("errors");
    const tc = await getTranslations("common");
    const latest = await orEmpty(getLatestProperties(await getLocale(), 6), "latest listings");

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
