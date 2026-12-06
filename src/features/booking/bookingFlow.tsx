"use client";

import { useEffect, useState } from "react";
import { Box, Button, Field, Flex, Input, SimpleGrid, Skeleton, Stack, Text, Textarea } from "@chakra-ui/react";
import { useForm } from "react-hook-form";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import NextLink from "next/link";

import { toaster } from "@/components/ui/toaster";
import { toCatalogueLanguage } from "@/i18n/locales";
import {
    PublicApiError,
    bookingCalendarUrl,
    createBooking,
    listBookableAgents,
} from "@/services/catalogue.browser";
import { agentName, type BookableAgent, type BookingConfirmation } from "@/types/booking.type";
import { BookingShell, Choice, ContactButtons, Notice, SectionTitle, outlineButton } from "./bookingParts";
import SlotPicker from "./slotPicker";

type State =
    | { status: "loading" }
    /** Nobody can be booked online: no calendar on the plan, or no agent has opened theirs. */
    | { status: "unavailable" }
    | { status: "error" }
    | { status: "ready"; agents: BookableAgent[] }
    | { status: "booked"; confirmation: BookingConfirmation };

interface Details {
    firstName: string;
    lastName: string;
    phone: string;
    email: string;
    visitorAddress: string;
    notes: string;
}

/**
 * The public "prise de rendez-vous": who, what, when, then the visitor's
 * details. Runs in the browser — the API rate limits per visitor IP.
 */
export default function BookingFlow() {
    const t = useTranslations("booking");
    const format = useFormatter();
    const locale = useLocale();

    const [state, setState] = useState<State>({ status: "loading" });
    const [agentSlug, setAgentSlug] = useState<string | null>(null);
    const [typeSlug, setTypeSlug] = useState<string | null>(null);
    const [startsAt, setStartsAt] = useState<string | null>(null);
    /** The clock the chosen time was shown on, so the summary reads the same. */
    const [timeZone, setTimeZone] = useState<string | undefined>();
    const [reloadKey, setReloadKey] = useState(0);
    const [attempt, setAttempt] = useState(0);

    const {
        register,
        handleSubmit,
        formState: { errors, isSubmitting },
    } = useForm<Details>({ mode: "onBlur" });

    useEffect(() => {
        let cancelled = false;
        listBookableAgents()
            .then((all) => {
                if (cancelled) return;
                const agents = all.filter((a) => a.types?.length);
                if (!agents.length) return setState({ status: "unavailable" });
                setState({ status: "ready", agents });
                // A single agent, or a single kind of meeting, is not a choice.
                if (agents.length === 1) {
                    setAgentSlug(agents[0].slug);
                    if (agents[0].types.length === 1) setTypeSlug(agents[0].types[0].slug);
                }
            })
            .catch((error) => {
                if (cancelled) return;
                const off = error instanceof PublicApiError && error.status === 404;
                setState({ status: off ? "unavailable" : "error" });
            });
        return () => {
            cancelled = true;
        };
    }, [attempt]);

    const header = { eyebrow: t("eyebrow"), title: t("title"), intro: t("intro") };

    if (state.status === "loading") {
        return (
            <BookingShell {...header}>
                <Stack gap={5}>
                    {Array.from({ length: 4 }, (_, i) => (
                        <Skeleton key={i} height="48px" />
                    ))}
                </Stack>
            </BookingShell>
        );
    }

    if (state.status === "unavailable") {
        return (
            <BookingShell {...header}>
                <Notice icon="mdi:calendar-clock-outline" title={t("unavailableTitle")} body={t("unavailableBody")}>
                    <ContactButtons whatsAppLabel={t("whatsApp")} />
                </Notice>
            </BookingShell>
        );
    }

    if (state.status === "error") {
        return (
            <BookingShell {...header}>
                <Notice icon="mdi:cloud-alert-outline" title={t("errorTitle")} body={t("errorBody")}>
                    <Button
                        {...outlineButton}
                        onClick={() => {
                            setState({ status: "loading" });
                            setAttempt((n) => n + 1);
                        }}
                    >
                        {t("retry")}
                    </Button>
                    <ContactButtons whatsAppLabel={t("whatsApp")} />
                </Notice>
            </BookingShell>
        );
    }

    if (state.status === "booked") {
        const { confirmation } = state;
        const when = format.dateTime(new Date(confirmation.startsAt), {
            dateStyle: "full",
            timeStyle: "short",
            timeZone: confirmation.timeZone,
        });
        return (
            <BookingShell {...header}>
                <Notice icon="mdi:check-circle-outline" title={t("bookedTitle")} body={t("bookedBody", { when })}>
                    <Stack direction={{ base: "column", sm: "row" }} gap={3}>
                        <Button asChild {...outlineButton}>
                            <a href={bookingCalendarUrl(confirmation.manageToken)}>{t("addToCalendar")}</a>
                        </Button>
                        <Button asChild {...outlineButton}>
                            <NextLink href={`/rdv/${confirmation.manageToken}`}>{t("manage")}</NextLink>
                        </Button>
                    </Stack>
                </Notice>
            </BookingShell>
        );
    }

    const { agents } = state;
    const agent = agents.find((a) => a.slug === agentSlug) ?? null;
    const type = agent?.types.find((ty) => ty.slug === typeSlug) ?? null;
    const atVisitors = type?.locationMode === "VISITOR_ADDRESS";

    const pickAgent = (next: BookableAgent) => {
        setAgentSlug(next.slug);
        setTypeSlug(next.types.length === 1 ? next.types[0].slug : null);
        setStartsAt(null);
    };

    const submit = async (values: Details) => {
        if (!agent || !type || !startsAt) return;
        try {
            const confirmation = await createBooking({
                agentSlug: agent.slug,
                typeSlug: type.slug,
                startsAt,
                firstName: values.firstName.trim(),
                lastName: values.lastName.trim() || undefined,
                phone: values.phone.trim(),
                email: values.email.trim(),
                notes: values.notes.trim() || undefined,
                visitorAddress: atVisitors ? values.visitorAddress.trim() : undefined,
                lang: toCatalogueLanguage(locale),
            });
            setState({ status: "booked", confirmation });
            window.scrollTo({ top: 0, behavior: "smooth" });
        } catch (error) {
            const status = error instanceof PublicApiError ? error.status : 0;
            if (status === 409) {
                // Someone took the slot meanwhile: show what is still free.
                setStartsAt(null);
                setReloadKey((n) => n + 1);
            }
            toaster.create({
                title: t("submitErrorTitle"),
                description: t(status === 409 ? "slotTaken" : status === 429 ? "rateLimited" : "submitErrorBody"),
                type: "error",
            });
        }
    };

    const required = t("required");

    return (
        <BookingShell {...header}>
            <form onSubmit={handleSubmit(submit)} noValidate>
                <Stack gap={10}>
                    {agents.length > 1 && (
                        <Box>
                            <SectionTitle>{t("chooseAgent")}</SectionTitle>
                            <Flex gap={2} wrap="wrap">
                                {agents.map((a) => (
                                    <Choice key={a.slug} selected={a.slug === agentSlug} onClick={() => pickAgent(a)}>
                                        <Stack gap={0} align="flex-start">
                                            <Text fontWeight="600">{agentName(a) || a.slug}</Text>
                                            {a.title && <Text fontSize="xs">{a.title}</Text>}
                                        </Stack>
                                    </Choice>
                                ))}
                            </Flex>
                        </Box>
                    )}

                    {agent && (
                        <Box>
                            <SectionTitle>{t("chooseType")}</SectionTitle>
                            <Flex gap={2} wrap="wrap">
                                {agent.types.map((ty) => (
                                    <Choice
                                        key={ty.slug}
                                        selected={ty.slug === typeSlug}
                                        onClick={() => {
                                            setTypeSlug(ty.slug);
                                            setStartsAt(null);
                                        }}
                                    >
                                        <Stack gap={0} align="flex-start">
                                            <Text fontWeight="600">{ty.name}</Text>
                                            <Text fontSize="xs">
                                                {t("duration", { minutes: ty.durationMinutes })}
                                                {ty.locationMode ? ` · ${t(`locationMode.${ty.locationMode}`)}` : ""}
                                            </Text>
                                        </Stack>
                                    </Choice>
                                ))}
                            </Flex>
                            {type?.description && (
                                <Text fontSize="sm" color="whiteAlpha.700" mt={3}>
                                    {type.description}
                                </Text>
                            )}
                        </Box>
                    )}

                    {agent && type && (
                        <SlotPicker
                            // Remounted per agent and type so stale times never show.
                            key={`${agent.slug}/${type.slug}`}
                            agentSlug={agent.slug}
                            typeSlug={type.slug}
                            value={startsAt}
                            onChange={(next, zone) => {
                                setStartsAt(next);
                                if (zone) setTimeZone(zone);
                            }}
                            reloadKey={reloadKey}
                        />
                    )}

                    {startsAt && (
                        <Stack gap={5}>
                            <SectionTitle>{t("yourDetails")}</SectionTitle>

                            <SimpleGrid columns={{ base: 1, md: 2 }} gap={5}>
                                <Field.Root invalid={!!errors.firstName} required>
                                    <Field.Label>
                                        {t("firstName")}
                                        <Field.RequiredIndicator />
                                    </Field.Label>
                                    <Input autoComplete="given-name" maxLength={80} {...register("firstName", { required })} />
                                    <Field.ErrorText>{errors.firstName?.message}</Field.ErrorText>
                                </Field.Root>

                                <Field.Root>
                                    <Field.Label>{t("lastName")}</Field.Label>
                                    <Input autoComplete="family-name" maxLength={80} {...register("lastName")} />
                                </Field.Root>

                                <Field.Root invalid={!!errors.phone} required>
                                    <Field.Label>
                                        {t("phone")}
                                        <Field.RequiredIndicator />
                                    </Field.Label>
                                    <Input
                                        type="tel"
                                        autoComplete="tel"
                                        maxLength={30}
                                        {...register("phone", {
                                            required,
                                            pattern: { value: /^[+\d][\d\s().-]{5,}$/, message: t("invalidPhone") },
                                        })}
                                    />
                                    <Field.ErrorText>{errors.phone?.message}</Field.ErrorText>
                                </Field.Root>

                                <Field.Root invalid={!!errors.email} required>
                                    <Field.Label>
                                        {t("email")}
                                        <Field.RequiredIndicator />
                                    </Field.Label>
                                    <Input
                                        type="email"
                                        autoComplete="email"
                                        maxLength={200}
                                        {...register("email", {
                                            required,
                                            pattern: { value: /^[^\s@]+@[^\s@]+\.[^\s@]+$/, message: t("invalidEmail") },
                                        })}
                                    />
                                    <Field.HelperText>{t("emailHint")}</Field.HelperText>
                                    <Field.ErrorText>{errors.email?.message}</Field.ErrorText>
                                </Field.Root>
                            </SimpleGrid>

                            {atVisitors && (
                                <Field.Root invalid={!!errors.visitorAddress} required>
                                    <Field.Label>
                                        {t("visitorAddress")}
                                        <Field.RequiredIndicator />
                                    </Field.Label>
                                    <Input
                                        autoComplete="street-address"
                                        maxLength={300}
                                        {...register("visitorAddress", { required })}
                                    />
                                    <Field.ErrorText>{errors.visitorAddress?.message}</Field.ErrorText>
                                </Field.Root>
                            )}

                            <Field.Root>
                                <Field.Label>{t("notes")}</Field.Label>
                                <Textarea
                                    minH="110px"
                                    resize="vertical"
                                    maxLength={2000}
                                    placeholder={t("notesPlaceholder")}
                                    {...register("notes")}
                                />
                            </Field.Root>

                            <Text color="whiteAlpha.800" fontSize="sm">
                                {t("summary", {
                                    when: format.dateTime(new Date(startsAt), {
                                        dateStyle: "full",
                                        timeStyle: "short",
                                        timeZone,
                                    }),
                                })}
                            </Text>

                            <Button
                                type="submit"
                                loading={isSubmitting}
                                loadingText={t("submitting")}
                                alignSelf={{ base: "stretch", md: "flex-start" }}
                                bg="secondary.500"
                                color="brand.900"
                                borderRadius={0}
                                _hover={{ bg: "secondary.400" }}
                            >
                                {t("submit")}
                            </Button>
                        </Stack>
                    )}
                </Stack>
            </form>
        </BookingShell>
    );
}
