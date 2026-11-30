"use client";

import { useCallback, useEffect, useState } from "react";
import { Box, Button, Flex, Image, Skeleton, Stack, Text } from "@chakra-ui/react";
import { useFormatter, useTranslations } from "next-intl";

import Iconify from "@/components/ui/iconify";
import { siteConfig } from "@/config/site";
import { PublicApiError, openClientForm } from "@/services/catalogue.browser";
import type { ClientFormResponse, FicheFormResponse } from "@/types/catalogue.type";
import FicheForm from "./ficheForm";

/** Why a link cannot be filled. `closedStatus` comes from the API's 410 `details.status`. */
type Problem = "invalid" | "expired" | "submitted" | "revoked" | "unavailable" | "unsupported";

type State =
    | { status: "loading" }
    | { status: "problem"; problem: Problem }
    | { status: "ready"; data: FicheFormResponse }
    | { status: "sent"; agency: string };

const CLOSED: Record<string, Problem> = { EXPIRED: "expired", SUBMITTED: "submitted", REVOKED: "revoked" };

const ICONS: Record<Problem | "sent", string> = {
    invalid: "mdi:link-variant-off",
    expired: "mdi:clock-alert-outline",
    submitted: "mdi:check-circle-outline",
    revoked: "mdi:link-variant-off",
    unavailable: "mdi:cloud-alert-outline",
    unsupported: "mdi:file-document-outline",
    sent: "mdi:check-circle-outline",
};

function toProblem(error: unknown): Problem {
    if (!(error instanceof PublicApiError)) return "unavailable";
    if (error.status === 404) return "invalid";
    if (error.status === 410) return CLOSED[String(error.details?.status)] ?? "expired";
    return "unavailable";
}

/** A full-width message in place of the form. */
function Notice({ icon, title, body, action }: { icon: string; title: string; body: string; action?: React.ReactNode }) {
    return (
        <Stack align="center" textAlign="center" gap={4} py={{ base: 10, md: 16 }} maxW="lg" mx="auto">
            <Iconify icon={icon} w="48px" h="48px" color="var(--chakra-colors-secondary-500)" />
            <Text as="h2" fontSize={{ base: "xl", md: "2xl" }} color="white" fontWeight="600">
                {title}
            </Text>
            <Text color="whiteAlpha.800">{body}</Text>
            {action}
        </Stack>
    );
}

/**
 * The page a client-form link opens (`/fiche/{token}`). Everything runs in the
 * browser: the link carries the client's personal details, which must never
 * enter the site's server-side cache, and the API rate limits per visitor IP.
 */
export default function ClientFormPage({ token }: { token: string }) {
    const t = useTranslations("clientForm");
    const tc = useTranslations("common");
    const format = useFormatter();
    const [state, setState] = useState<State>({ status: "loading" });

    // State is only set once the request settles — the initial state is already
    // "loading", and `retry` sets it again before calling this.
    const load = useCallback(() => {
        openClientForm(token)
            .then((data: ClientFormResponse) => {
                setState(
                    data.form.kind === "FICHE"
                        ? { status: "ready", data: data as FicheFormResponse }
                        : { status: "problem", problem: "unsupported" },
                );
            })
            .catch((error) => setState({ status: "problem", problem: toProblem(error) }));
    }, [token]);

    useEffect(load, [load]);

    const retry = () => {
        setState({ status: "loading" });
        load();
    };

    const phone = siteConfig.contact.phone;
    const callUs = (
        <Button asChild variant="outline" borderColor="secondary.500" color="secondary.400" borderRadius={0}>
            <a href={`tel:${phone.replace(/\s/g, "")}`}>
                <Iconify icon="mdi:phone-outline" w="16px" h="16px" />
                {phone}
            </a>
        </Button>
    );

    let body: React.ReactNode;
    if (state.status === "loading") {
        body = (
            <Stack gap={5}>
                {Array.from({ length: 5 }, (_, i) => (
                    <Skeleton key={i} height="48px" />
                ))}
            </Stack>
        );
    } else if (state.status === "problem") {
        const { problem } = state;
        body = (
            <Notice
                icon={ICONS[problem]}
                title={t(`problems.${problem}Title`)}
                body={t(`problems.${problem}Body`)}
                action={
                    problem === "unavailable" ? (
                        <Button onClick={retry} variant="outline" borderColor="secondary.500" color="secondary.400" borderRadius={0}>
                            {tc("retry")}
                        </Button>
                    ) : problem === "submitted" ? undefined : (
                        callUs
                    )
                }
            />
        );
    } else if (state.status === "sent") {
        body = <Notice icon={ICONS.sent} title={t("successTitle")} body={t("successBody", { agency: state.agency })} />;
    } else {
        const { data } = state;
        const existing = !data.form.isNewClient;
        body = (
            <Stack gap={8}>
                <Stack gap={2}>
                    <Text color="whiteAlpha.900">
                        {t(existing ? "introExisting" : "introNew", { agency: data.agency.name })}
                    </Text>
                    <Text fontSize="sm" color="whiteAlpha.600">
                        {t("expires", { date: format.dateTime(new Date(data.form.expiresAt), { dateStyle: "long" }) })}
                    </Text>
                </Stack>
                <FicheForm token={token} data={data} onSubmitted={() => setState({ status: "sent", agency: data.agency.name })} />
            </Stack>
        );
    }

    const agency = state.status === "ready" ? state.data.agency : null;
    const title =
        state.status === "ready" && !state.data.form.isNewClient ? t("titleExisting") : t("titleNew");

    return (
        <>
            <Box pt="120px" pb={{ base: 10, md: 14 }} px={4} bg="brand.600" textAlign="center">
                {agency?.logoUrl && (
                    <Flex justify="center" mb={5}>
                        <Image src={agency.logoUrl} alt={agency.name} maxH="56px" objectFit="contain" />
                    </Flex>
                )}
                <Text color="secondary.500" fontSize="xs" textTransform="uppercase" letterSpacing="widest" fontWeight="600" mb={3}>
                    {t("eyebrow")}
                </Text>
                <Text as="h1" fontSize={{ base: "3xl", md: "4xl" }} fontWeight="600" color="white">
                    {title}
                </Text>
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
                    {body}
                </Box>
            </Box>
        </>
    );
}
