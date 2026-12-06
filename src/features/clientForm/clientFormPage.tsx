"use client";

import { useCallback, useEffect, useState } from "react";
import { Box, Button, Flex, Image, Skeleton, Stack, Text } from "@chakra-ui/react";
import { useFormatter, useTranslations } from "next-intl";

import Iconify from "@/components/ui/iconify";
import { siteConfig } from "@/config/site";
import { PublicApiError, openClientForm } from "@/services/catalogue.browser";
import type { ClientFormKind, ClientFormResponse } from "@/types/catalogue.type";
import FicheForm from "./ficheForm";
import GuestCheckinForm from "./guestCheckinForm";
import MandateDetailsForm from "./mandateDetailsForm";
import OfferForm from "./offerForm";
import RentalApplicationForm from "./rentalApplicationForm";
import ReviewRequestForm from "./reviewRequestForm";
import ViewingFeedbackForm from "./viewingFeedbackForm";

/**
 * Why a link cannot be filled. A 410's `details.status` names a closed link
 * (EXPIRED, SUBMITTED, REVOKED); any other 410 means what the form is about
 * moved on — a mandate signed, a stay cancelled, a deal closed: "closed".
 */
type Problem = "invalid" | "expired" | "submitted" | "revoked" | "closed" | "unavailable" | "unsupported";

type State =
    | { status: "loading" }
    | { status: "problem"; problem: Problem }
    | { status: "ready"; data: ClientFormResponse }
    | { status: "sent"; agency: string; kind: ClientFormKind };

/** The kinds this site renders. A newer kind the API adds opens the "contact us" notice until it is built. */
const SUPPORTED = new Set<string>([
    "FICHE",
    "MANDATE_DETAILS",
    "VIEWING_FEEDBACK",
    "OFFER",
    "RENTAL_APPLICATION",
    "GUEST_CHECKIN",
    "REVIEW_REQUEST",
]);

const CLOSED: Record<string, Problem> = { EXPIRED: "expired", SUBMITTED: "submitted", REVOKED: "revoked" };

const ICONS: Record<Problem | "sent", string> = {
    invalid: "mdi:link-variant-off",
    expired: "mdi:clock-alert-outline",
    submitted: "mdi:check-circle-outline",
    revoked: "mdi:link-variant-off",
    closed: "mdi:lock-outline",
    unavailable: "mdi:cloud-alert-outline",
    unsupported: "mdi:file-document-outline",
    sent: "mdi:check-circle-outline",
};

function toProblem(error: unknown): Problem {
    if (!(error instanceof PublicApiError)) return "unavailable";
    if (error.status === 404) return "invalid";
    if (error.status === 410) return CLOSED[String(error.details?.status)] ?? "closed";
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
                    SUPPORTED.has(data.form.kind)
                        ? { status: "ready", data }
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
        body = (
            <Notice
                icon={ICONS.sent}
                title={t("successTitle")}
                body={state.kind === "FICHE" ? t("successBody", { agency: state.agency }) : t(`kinds.${state.kind}.success`, { agency: state.agency })}
            />
        );
    } else {
        const { data } = state;
        const sent = () => setState({ status: "sent", agency: data.agency.name, kind: data.form.kind });
        const intro =
            data.form.kind === "FICHE"
                ? t(data.form.isNewClient ? "introNew" : "introExisting", { agency: data.agency.name })
                : t(`kinds.${data.form.kind}.intro`, { agency: data.agency.name });
        body = (
            <Stack gap={8}>
                <Stack gap={2}>
                    <Text color="whiteAlpha.900">{intro}</Text>
                    <Text fontSize="sm" color="whiteAlpha.600">
                        {t("expires", { date: format.dateTime(new Date(data.form.expiresAt), { dateStyle: "long" }) })}
                    </Text>
                </Stack>
                {renderForm(token, data, sent)}
            </Stack>
        );
    }

    const data = state.status === "ready" ? state.data : null;
    const agency = data?.agency ?? null;
    const kind = data?.form.kind ?? (state.status === "sent" ? state.kind : "FICHE");
    const eyebrow = kind === "FICHE" ? t("eyebrow") : t(`kinds.${kind}.eyebrow`);
    const title =
        kind !== "FICHE"
            ? t(`kinds.${kind}.title`)
            : data?.form.kind === "FICHE" && !data.form.isNewClient
                ? t("titleExisting")
                : t("titleNew");

    return (
        <>
            <Box pt={{ base: "168px", md: "200px" }} pb={{ base: 10, md: 14 }} px={4} bg="brand.600" textAlign="center">
                {agency?.logoUrl && (
                    <Flex justify="center" mb={5}>
                        <Image src={agency.logoUrl} alt={agency.name} maxH="56px" objectFit="contain" />
                    </Flex>
                )}
                <Text color="secondary.500" fontSize="xs" textTransform="uppercase" letterSpacing="widest" fontWeight="600" mb={3}>
                    {eyebrow}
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

/** The form for the link's kind. */
function renderForm(token: string, data: ClientFormResponse, onSubmitted: () => void): React.ReactNode {
    switch (data.form.kind) {
        case "FICHE":
            return <FicheForm token={token} data={data as Extract<ClientFormResponse, { form: { kind: "FICHE" } }>} onSubmitted={onSubmitted} />;
        case "MANDATE_DETAILS":
            return <MandateDetailsForm token={token} data={data as Extract<ClientFormResponse, { form: { kind: "MANDATE_DETAILS" } }>} onSubmitted={onSubmitted} />;
        case "VIEWING_FEEDBACK":
            return <ViewingFeedbackForm token={token} data={data as Extract<ClientFormResponse, { form: { kind: "VIEWING_FEEDBACK" } }>} onSubmitted={onSubmitted} />;
        case "OFFER":
            return <OfferForm token={token} data={data as Extract<ClientFormResponse, { form: { kind: "OFFER" } }>} onSubmitted={onSubmitted} />;
        case "RENTAL_APPLICATION":
            return <RentalApplicationForm token={token} data={data as Extract<ClientFormResponse, { form: { kind: "RENTAL_APPLICATION" } }>} onSubmitted={onSubmitted} />;
        case "GUEST_CHECKIN":
            return <GuestCheckinForm token={token} data={data as Extract<ClientFormResponse, { form: { kind: "GUEST_CHECKIN" } }>} onSubmitted={onSubmitted} />;
        case "REVIEW_REQUEST":
            return <ReviewRequestForm token={token} data={data as Extract<ClientFormResponse, { form: { kind: "REVIEW_REQUEST" } }>} onSubmitted={onSubmitted} />;
    }
}
