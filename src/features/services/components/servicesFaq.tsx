import { Box, Stack, Text } from "@chakra-ui/react";
import { getTranslations } from "next-intl/server";

import JsonLd from "@/components/seo/jsonLd";

interface Entry {
    q: string;
    a: string;
}

/**
 * The questions visitors ask before getting in touch, answered on the page and
 * repeated as `FAQPage` structured data.
 */
export default async function ServicesFaq() {
    const t = await getTranslations("services.faq");
    const items = t.raw("items") as Entry[];

    const schema = {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        mainEntity: items.map(({ q, a }) => ({
            "@type": "Question",
            name: q,
            acceptedAnswer: { "@type": "Answer", text: a },
        })),
    };

    return (
        <Box bg="brand.700" color="white" px={{ base: 4, md: 8 }} py={{ base: 12, md: 20 }}>
            <JsonLd data={schema} />
            <Box maxW="820px" mx="auto">
                <Text as="h2" fontSize={{ base: "2xl", md: "3xl" }} fontWeight="600" mb={{ base: 8, md: 10 }} textAlign="center">
                    {t("title")}
                </Text>
                <Stack gap={0}>
                    {items.map(({ q, a }) => (
                        <Box key={q} borderTop="1px solid" borderColor="whiteAlpha.200" py={6}>
                            <Text as="h3" fontSize={{ base: "md", md: "lg" }} fontWeight="600" color="secondary.400" mb={2}>
                                {q}
                            </Text>
                            <Text color="secondary.300" fontSize={{ base: "sm", md: "md" }} lineHeight="tall">
                                {a}
                            </Text>
                        </Box>
                    ))}
                </Stack>
            </Box>
        </Box>
    );
}
