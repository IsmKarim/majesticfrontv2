"use client";

import { useEffect, useState } from "react";
import { Box, Button, Flex, Skeleton, Stack, Text } from "@chakra-ui/react";
import { useFormatter, useTranslations } from "next-intl";

import { getBookingSlots } from "@/services/catalogue.browser";
import type { BookingSlots } from "@/types/booking.type";
import { Choice, SectionTitle, outlineButton } from "./bookingParts";

/** The API serves 31 days at most per call. */
const WINDOW_DAYS = 30;

const isoDate = (date: Date) => date.toISOString().slice(0, 10);

type State =
    | { status: "loading" }
    | { status: "error" }
    | { status: "ready"; data: BookingSlots };

interface SlotPickerProps {
    agentSlug: string;
    typeSlug: string;
    /** The chosen start, an ISO instant. */
    value: string | null;
    /** `timeZone` is the clock the times were shown on. */
    onChange: (startsAt: string | null, timeZone?: string) => void;
    /** Change it to fetch the slots again — after a slot turned out taken. */
    reloadKey?: number;
}

/** Pick a day, then a time, among the starts the agent still has free. */
export default function SlotPicker({ agentSlug, typeSlug, value, onChange, reloadKey = 0 }: SlotPickerProps) {
    const t = useTranslations("booking");
    const format = useFormatter();
    const [state, setState] = useState<State>({ status: "loading" });
    const [day, setDay] = useState<string | null>(null);
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        let cancelled = false;
        const from = new Date();
        const to = new Date(from.getTime() + WINDOW_DAYS * 86_400_000);

        getBookingSlots(agentSlug, typeSlug, isoDate(from), isoDate(to))
            .then((data) => {
                if (cancelled) return;
                const open = data.days.filter((d) => d.slots.length > 0);
                setState({ status: "ready", data: { ...data, days: open } });
                setDay(open[0]?.date ?? null);
            })
            .catch(() => {
                if (!cancelled) setState({ status: "error" });
            });

        return () => {
            cancelled = true;
        };
    }, [agentSlug, typeSlug, reloadKey, attempt]);

    if (state.status === "loading") {
        return (
            <Stack gap={3}>
                <Skeleton height="56px" />
                <Skeleton height="96px" />
            </Stack>
        );
    }

    if (state.status === "error") {
        return (
            <Stack gap={3} align="flex-start">
                <Text color="whiteAlpha.800">{t("slotsError")}</Text>
                <Button
                    {...outlineButton}
                    onClick={() => {
                        setState({ status: "loading" });
                        setAttempt((n) => n + 1);
                    }}
                >
                    {t("retry")}
                </Button>
            </Stack>
        );
    }

    const { days, timeZone } = state.data;
    if (!days.length) return <Text color="whiteAlpha.800">{t("noSlots")}</Text>;

    const slots = days.find((d) => d.date === day)?.slots ?? [];

    return (
        <Stack gap={6}>
            <Box>
                <SectionTitle>{t("chooseDay")}</SectionTitle>
                {/* One scrolling row: a month of days would otherwise bury the times. */}
                <Flex gap={2} overflowX="auto" pb={2}>
                    {days.map((d) => {
                        // Noon UTC keeps the calendar date whatever the viewer's zone.
                        const date = new Date(`${d.date}T12:00:00Z`);
                        return (
                            <Choice
                                key={d.date}
                                selected={d.date === day}
                                onClick={() => {
                                    setDay(d.date);
                                    onChange(null);
                                }}
                                flexShrink={0}
                                minW="76px"
                            >
                                <Stack gap={0} align="center">
                                    <Text fontSize="xs" textTransform="uppercase">
                                        {format.dateTime(date, { weekday: "short", timeZone: "UTC" })}
                                    </Text>
                                    <Text fontSize="lg" fontWeight="600" lineHeight="short">
                                        {format.dateTime(date, { day: "numeric", timeZone: "UTC" })}
                                    </Text>
                                    <Text fontSize="xs">{format.dateTime(date, { month: "short", timeZone: "UTC" })}</Text>
                                </Stack>
                            </Choice>
                        );
                    })}
                </Flex>
            </Box>

            <Box>
                <SectionTitle>{t("chooseTime")}</SectionTitle>
                <Flex gap={2} wrap="wrap">
                    {slots.map((slot) => (
                        <Choice key={slot} selected={slot === value} onClick={() => onChange(slot, timeZone)} minW="76px">
                            {format.dateTime(new Date(slot), { hour: "2-digit", minute: "2-digit", timeZone })}
                        </Choice>
                    ))}
                </Flex>
                <Text fontSize="xs" color="whiteAlpha.600" mt={3}>
                    {t("timeZoneNote", { timeZone: timeZone.replace(/_/g, " ") })}
                </Text>
            </Box>
        </Stack>
    );
}
