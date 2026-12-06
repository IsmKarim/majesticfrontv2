"use client";

import { Box, Button, Stack, Text } from "@chakra-ui/react";
import Iconify from "@/components/ui/iconify";
import { siteConfig } from "@/config/site";
import { whatsAppNumber } from "@/features/properties/whatsapp";

/** The page frame both booking pages share: a title band, then one card. */
export function BookingShell({ eyebrow, title, intro, children }: {
    eyebrow: string;
    title: string;
    intro?: string;
    children: React.ReactNode;
}) {
    return (
        <>
            <Box pt={{ base: "168px", md: "200px" }} pb={{ base: 10, md: 14 }} px={4} bg="brand.600" textAlign="center">
                <Text color="secondary.500" fontSize="xs" textTransform="uppercase" letterSpacing="widest" fontWeight="600" mb={3}>
                    {eyebrow}
                </Text>
                <Text as="h1" fontSize={{ base: "3xl", md: "4xl" }} fontWeight="600" color="white">
                    {title}
                </Text>
                {intro && (
                    <Text color="secondary.300" fontSize={{ base: "sm", md: "md" }} maxW="640px" mx="auto" mt={4} lineHeight="tall">
                        {intro}
                    </Text>
                )}
            </Box>
            <Box bg="brand.700" px={4} py={{ base: 10, md: 14 }}>
                <Box
                    maxW="3xl"
                    mx="auto"
                    bg="whiteAlpha.50"
                    border="1px solid"
                    borderColor="whiteAlpha.200"
                    p={{ base: 5, md: 10 }}
                    color="white"
                >
                    {children}
                </Box>
            </Box>
        </>
    );
}

/** A full-width message in place of the content. */
export function Notice({ icon, title, body, children }: {
    icon: string;
    title: string;
    body?: string;
    children?: React.ReactNode;
}) {
    return (
        <Stack align="center" textAlign="center" gap={4} py={{ base: 6, md: 10 }} maxW="lg" mx="auto">
            <Iconify icon={icon} w="48px" h="48px" color="var(--chakra-colors-secondary-500)" />
            <Text as="h2" fontSize={{ base: "xl", md: "2xl" }} color="white" fontWeight="600">
                {title}
            </Text>
            {body && <Text color="whiteAlpha.800">{body}</Text>}
            {children}
        </Stack>
    );
}

/** One option among several: an agent, a kind of meeting, a day, a time. */
export function Choice({ selected, onClick, children, ...rest }: {
    selected: boolean;
    onClick: () => void;
    children: React.ReactNode;
} & Omit<React.ComponentProps<typeof Button>, "onClick" | "children">) {
    return (
        <Button
            type="button"
            onClick={onClick}
            aria-pressed={selected}
            variant="outline"
            borderRadius={0}
            h="auto"
            py={2}
            px={4}
            borderColor={selected ? "secondary.500" : "whiteAlpha.300"}
            bg={selected ? "secondary.500" : "transparent"}
            color={selected ? "brand.900" : "white"}
            _hover={{ borderColor: "secondary.500", bg: selected ? "secondary.400" : "whiteAlpha.100" }}
            {...rest}
        >
            {children}
        </Button>
    );
}

export function SectionTitle({ children }: { children: React.ReactNode }) {
    return (
        <Text fontSize="xs" textTransform="uppercase" letterSpacing="widest" fontWeight="600" color="secondary.400" mb={3}>
            {children}
        </Text>
    );
}

const outline = { variant: "outline", borderColor: "secondary.500", color: "secondary.400", borderRadius: 0 } as const;

/** The ways to reach the agency when booking online is not possible. */
export function ContactButtons({ whatsAppLabel }: { whatsAppLabel: string }) {
    const phone = siteConfig.contact.phone;
    return (
        <Stack direction={{ base: "column", sm: "row" }} gap={3}>
            <Button asChild {...outline}>
                <a href={`https://wa.me/${whatsAppNumber(siteConfig.contact.whatsapp)}`} target="_blank" rel="noopener noreferrer">
                    <Iconify icon="mdi:whatsapp" w="16px" h="16px" />
                    {whatsAppLabel}
                </a>
            </Button>
            <Button asChild {...outline}>
                <a href={`tel:${phone.replace(/[^\d+]/g, "")}`}>
                    <Iconify icon="mdi:phone-outline" w="16px" h="16px" />
                    {phone}
                </a>
            </Button>
        </Stack>
    );
}

export const outlineButton = outline;
