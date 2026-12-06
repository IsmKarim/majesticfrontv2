"use client";

import { useCallback, useEffect, useState } from "react";
import { Box, Button, Skeleton, Stack, Text } from "@chakra-ui/react";
import { useFormatter, useTranslations } from "next-intl";

import { toaster } from "@/components/ui/toaster";
import {
    PublicApiError,
    bookingCalendarUrl,
    cancelBooking,
    getBooking,
    rescheduleBooking,
} from "@/services/catalogue.browser";
import { agentName, type Booking } from "@/types/booking.type";
import { BookingShell, ContactButtons, Notice, SectionTitle, outlineButton } from "./bookingParts";
import SlotPicker from "./slotPicker";

type State =
    | { status: "loading" }
    | { status: "invalid" }
    | { status: "error" }
    | { status: "ready"; booking: Booking };

type Mode = "view" | "moving" | "cancelling";

function Row({ label, value }: { label: string; value?: string | null }) {
    if (!value) return null;
    return (
        <Box>
            <SectionTitle>{label}</SectionTitle>
            <Text color="white" mt={-2}>
                {value}
            </Text>
        </Box>
    );
}

/**
 * The page behind the link in a booking's confirmation email
 * (`{websiteUrl}/rdv/{manageToken}`): see the meeting, move it or cancel it.
 */
export default function ManageBooking({ token }: { token: string }) {
    const t = useTranslations("booking");
    const format = useFormatter();
    const [state, setState] = useState<State>({ status: "loading" });
    const [mode, setMode] = useState<Mode>("view");
    const [newStart, setNewStart] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [reloadKey, setReloadKey] = useState(0);

    const load = useCallback(() => {
        getBooking(token)
            .then((booking) => setState({ status: "ready", booking }))
            .catch((error) => {
                const missing = error instanceof PublicApiError && error.status === 404;
                setState({ status: missing ? "invalid" : "error" });
            });
    }, [token]);

    useEffect(load, [load]);

    const header = { eyebrow: t("eyebrow"), title: t("manageTitle") };

    if (state.status === "loading") {
        return (
            <BookingShell {...header}>
                <Stack gap={5}>
                    {Array.from({ length: 3 }, (_, i) => (
                        <Skeleton key={i} height="48px" />
                    ))}
                </Stack>
            </BookingShell>
        );
    }

    if (state.status === "invalid") {
        return (
            <BookingShell {...header}>
                <Notice icon="mdi:link-variant-off" title={t("invalidTitle")} body={t("invalidBody")}>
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
                            load();
                        }}
                    >
                        {t("retry")}
                    </Button>
                </Notice>
            </BookingShell>
        );
    }

    const { booking } = state;
    const cancelled = /CANCEL/i.test(booking.status);
    const agentSlug = booking.agent?.slug;
    const typeSlug = booking.type?.slug;
    const when = format.dateTime(new Date(booking.startsAt), {
        dateStyle: "full",
        timeStyle: "short",
        timeZone: booking.timeZone,
    });

    /** Runs a change, then shows the booking as the API now has it. */
    const run = async (action: () => Promise<void>, done: string) => {
        setBusy(true);
        try {
            await action();
            toaster.create({ title: done, type: "success" });
            setMode("view");
            setNewStart(null);
            load();
        } catch (error) {
            const status = error instanceof PublicApiError ? error.status : 0;
            if (status === 409) {
                setNewStart(null);
                setReloadKey((n) => n + 1);
            }
            // 410: it started, or was closed from the agency's side meanwhile.
            if (status === 410) load();
            toaster.create({
                title: t("submitErrorTitle"),
                description: t(
                    status === 409 ? "slotTaken" : status === 410 ? "noLongerChangeable" : status === 429 ? "rateLimited" : "submitErrorBody",
                ),
                type: "error",
            });
        } finally {
            setBusy(false);
        }
    };

    return (
        <BookingShell {...header}>
            <Stack gap={8}>
                {cancelled && (
                    <Text color="secondary.300" fontWeight="600">
                        {t("cancelledNotice")}
                    </Text>
                )}

                <Stack gap={6} opacity={cancelled ? 0.6 : 1}>
                    <Row label={t("when")} value={when} />
                    <Row label={t("what")} value={booking.type?.name} />
                    <Row label={t("withWhom")} value={agentName(booking.agent)} />
                    <Row label={t("where")} value={booking.location} />
                </Stack>

                {mode === "view" && !cancelled && (
                    <Stack direction={{ base: "column", sm: "row" }} gap={3}>
                        <Button asChild {...outlineButton}>
                            <a href={bookingCalendarUrl(token)}>{t("addToCalendar")}</a>
                        </Button>
                        {booking.canChange && agentSlug && typeSlug && (
                            <Button {...outlineButton} onClick={() => setMode("moving")}>
                                {t("move")}
                            </Button>
                        )}
                        {booking.canChange && (
                            <Button {...outlineButton} onClick={() => setMode("cancelling")}>
                                {t("cancel")}
                            </Button>
                        )}
                    </Stack>
                )}

                {!booking.canChange && !cancelled && (
                    <Text fontSize="sm" color="whiteAlpha.700">
                        {t("noLongerChangeable")}
                    </Text>
                )}

                {mode === "moving" && agentSlug && typeSlug && (
                    <Stack gap={6}>
                        <SlotPicker
                            agentSlug={agentSlug}
                            typeSlug={typeSlug}
                            value={newStart}
                            onChange={setNewStart}
                            reloadKey={reloadKey}
                        />
                        <Stack direction={{ base: "column", sm: "row" }} gap={3}>
                            <Button
                                bg="secondary.500"
                                color="brand.900"
                                borderRadius={0}
                                _hover={{ bg: "secondary.400" }}
                                disabled={!newStart}
                                loading={busy}
                                onClick={() => newStart && run(() => rescheduleBooking(token, newStart), t("moved"))}
                            >
                                {t("confirmMove")}
                            </Button>
                            <Button {...outlineButton} disabled={busy} onClick={() => setMode("view")}>
                                {t("back")}
                            </Button>
                        </Stack>
                    </Stack>
                )}

                {mode === "cancelling" && (
                    <Stack gap={4}>
                        <Text color="whiteAlpha.900">{t("cancelConfirm")}</Text>
                        <Stack direction={{ base: "column", sm: "row" }} gap={3}>
                            <Button
                                bg="secondary.500"
                                color="brand.900"
                                borderRadius={0}
                                _hover={{ bg: "secondary.400" }}
                                loading={busy}
                                onClick={() => run(() => cancelBooking(token), t("cancelledDone"))}
                            >
                                {t("confirmCancel")}
                            </Button>
                            <Button {...outlineButton} disabled={busy} onClick={() => setMode("view")}>
                                {t("back")}
                            </Button>
                        </Stack>
                    </Stack>
                )}
            </Stack>
        </BookingShell>
    );
}
