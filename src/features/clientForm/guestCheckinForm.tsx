"use client";

import { useMemo, useRef, useState } from "react";
import { Alert, Box, Button, Field, Flex, Input, SimpleGrid, Stack, Text } from "@chakra-ui/react";
import { Controller, useFieldArray, useForm, useWatch, type FieldPath } from "react-hook-form";
import { useFormatter, useLocale, useTranslations } from "next-intl";

import FormSelect from "@/components/ui/formSelect";
import Iconify from "@/components/ui/iconify";
import { PublicApiError, scanGuestId, submitClientForm } from "@/services/catalogue.browser";
import type { ClientFormGuest, GuestCheckinFormResponse, GuestIdScanResult, GuestIdType } from "@/types/catalogue.type";
import { COUNTRIES, GUEST_ID_TYPES } from "./clientForm.options";
import { ConsentField, FormFooter, PropertyCard, Section, given, submitErrorMessage, todayIso } from "./formParts";

/** The API's own ceiling on a guest list, whatever the booking. */
const MAX_GUESTS = 30;
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];

interface GuestValues {
    fullName: string;
    idType: GuestIdType | "";
    idNumber: string;
    nationality: string;
    birthDate: string;
}

interface Values {
    guests: GuestValues[];
    expectedArrivalTime: string;
    consent: boolean;
}

const EMPTY_GUEST: GuestValues = { fullName: "", idType: "", idNumber: "", nationality: "", birthDate: "" };

function toGuestValues(g: ClientFormGuest): GuestValues {
    return {
        fullName: g.fullName ?? "",
        idType: g.idType ?? "",
        idNumber: g.idNumber ?? "",
        nationality: g.nationality ?? "",
        birthDate: g.birthDate?.slice(0, 10) ?? "",
    };
}

function toGuest(v: GuestValues): ClientFormGuest {
    const guest: ClientFormGuest = { fullName: v.fullName.trim() };
    if (v.idType) guest.idType = v.idType;
    if (given(v.idNumber)) guest.idNumber = given(v.idNumber);
    if (given(v.nationality)) guest.nationality = given(v.nationality);
    if (v.birthDate) guest.birthDate = v.birthDate;
    return guest;
}

/** "15:00:00" or "15:00" → "15:00", what a time input and the API both take. */
const hhmm = (time: string | null | undefined) => time?.slice(0, 5) ?? "";

/**
 * Reads a guest's papers to fill their row: a passport's data page, or a
 * card's front and the back that carries its MRZ. Nothing is stored — the
 * guest checks what was read before sending.
 */
function IdScan({ token, onRead }: { token: string; onRead: (result: GuestIdScanResult) => void }) {
    const t = useTranslations("clientForm");
    const [open, setOpen] = useState(false);
    const [front, setFront] = useState<File | null>(null);
    const [back, setBack] = useState<File | null>(null);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const [warnings, setWarnings] = useState<string[] | null>(null);
    const frontInput = useRef<HTMLInputElement>(null);
    const backInput = useRef<HTMLInputElement>(null);

    const pick = (file: File | undefined, set: (f: File | null) => void) => {
        setProblem(null);
        if (!file) return set(null);
        if (!PHOTO_TYPES.includes(file.type)) return setProblem(t("checkin.scanWrongType"));
        if (file.size > MAX_PHOTO_BYTES) return setProblem(t("checkin.scanTooBig"));
        set(file);
    };

    async function read() {
        if (!front) return;
        setBusy(true);
        setProblem(null);
        setWarnings(null);
        try {
            const result = await scanGuestId(token, front, back ?? undefined);
            if (result.source === "NONE") {
                setProblem(t("checkin.scanNothing"));
            } else {
                onRead(result);
                setWarnings(result.warnings);
                setFront(null);
                setBack(null);
            }
        } catch (error) {
            setProblem(
                error instanceof PublicApiError && error.status === 429
                    ? t("errors.rateLimited")
                    : error instanceof PublicApiError && error.status === 422
                        ? t("checkin.scanWrongType")
                        : t("checkin.scanFailed"),
            );
        } finally {
            setBusy(false);
        }
    }

    if (!open) {
        return (
            <Button
                type="button"
                variant="outline"
                size="sm"
                alignSelf="flex-start"
                borderColor="secondary.500"
                color="secondary.400"
                borderRadius={0}
                onClick={() => setOpen(true)}
            >
                <Iconify icon="mdi:card-account-details-outline" w="16px" h="16px" />
                {t("checkin.scan")}
            </Button>
        );
    }

    const fileButton = (label: string, file: File | null, input: React.RefObject<HTMLInputElement | null>, set: (f: File | null) => void) => (
        <Stack gap={1}>
            <Text fontSize="sm" color="whiteAlpha.800">
                {label}
            </Text>
            <input
                ref={input}
                type="file"
                accept={PHOTO_TYPES.join(",")}
                capture="environment"
                hidden
                onChange={(e) => pick(e.target.files?.[0], set)}
            />
            <Button
                type="button"
                variant="outline"
                size="sm"
                borderColor="whiteAlpha.400"
                color="whiteAlpha.900"
                borderRadius={0}
                justifyContent="flex-start"
                onClick={() => input.current?.click()}
            >
                <Iconify icon={file ? "mdi:check" : "mdi:camera-outline"} w="16px" h="16px" />
                <Text as="span" truncate>
                    {file ? file.name : t("checkin.scanChoose")}
                </Text>
            </Button>
        </Stack>
    );

    return (
        <Stack gap={4} border="1px dashed" borderColor="whiteAlpha.300" p={4}>
            <Text fontSize="sm" color="whiteAlpha.700">
                {t("checkin.scanIntro")}
            </Text>
            <SimpleGrid columns={{ base: 1, md: 2 }} gap={4}>
                {fileButton(t("checkin.scanFront"), front, frontInput, setFront)}
                {fileButton(t("checkin.scanBack"), back, backInput, setBack)}
            </SimpleGrid>
            <Flex gap={3} wrap="wrap">
                <Button
                    type="button"
                    size="sm"
                    bg="secondary.500"
                    color="brand.900"
                    borderRadius={0}
                    disabled={!front}
                    loading={busy}
                    loadingText={t("checkin.scanReading")}
                    onClick={read}
                >
                    {t("checkin.scanRead")}
                </Button>
                <Button type="button" size="sm" variant="ghost" color="whiteAlpha.700" onClick={() => setOpen(false)}>
                    {t("checkin.scanClose")}
                </Button>
            </Flex>
            {problem && (
                <Alert.Root status="error">
                    <Alert.Indicator />
                    <Alert.Title>{problem}</Alert.Title>
                </Alert.Root>
            )}
            {warnings && (
                <Alert.Root status={warnings.length ? "warning" : "success"}>
                    <Alert.Indicator />
                    <Alert.Content>
                        <Alert.Title>{t("checkin.scanDone")}</Alert.Title>
                        {warnings.map((w) => (
                            <Alert.Description key={w}>
                                {t.has(`checkin.scanWarnings.${w}`) ? t(`checkin.scanWarnings.${w}`) : w}
                            </Alert.Description>
                        ))}
                    </Alert.Content>
                </Alert.Root>
            )}
        </Stack>
    );
}

/**
 * GUEST_CHECKIN — before a short stay, the booker lists everyone staying with
 * their papers (Moroccan law asks the host to declare guests), and says when
 * they expect to arrive. The list replaces what the agency had.
 */
export default function GuestCheckinForm({
    token,
    data,
    onSubmitted,
}: {
    token: string;
    data: GuestCheckinFormResponse;
    onSubmitted: () => void;
}) {
    const t = useTranslations("clientForm");
    const format = useFormatter();
    const locale = useLocale();
    const { stay } = data;
    const partySize = stay.adults + stay.children;
    const maxGuests = Math.max(1, Math.min(MAX_GUESTS, partySize));

    const {
        register,
        control,
        handleSubmit,
        setError,
        setValue,
        clearErrors,
        formState: { errors, isSubmitting },
    } = useForm<Values>({
        defaultValues: {
            guests: data.guests.length ? data.guests.slice(0, maxGuests).map(toGuestValues) : [EMPTY_GUEST],
            expectedArrivalTime: hhmm(stay.expectedArrivalTime),
            consent: false,
        },
        mode: "onBlur",
    });
    const guests = useFieldArray({ control, name: "guests" });
    const nationalities = useWatch({ control, name: "guests" }).map((g) => g.nationality);

    const countryNames = useMemo(() => {
        try {
            return new Intl.DisplayNames([locale], { type: "region" });
        } catch {
            return null;
        }
    }, [locale]);
    /** A record may hold a code outside the list, or a word ("Marocaine"): it is offered as it is. */
    const nationalityOptions = (current: string) => {
        const codes: string[] = [...COUNTRIES];
        if (current && !codes.includes(current)) codes.push(current);
        return codes.map((c) => {
            let label = c;
            if (/^[A-Z]{2}$/.test(c)) {
                try {
                    label = countryNames?.of(c) ?? c;
                } catch {
                    // An unknown region code reads as itself.
                }
            }
            return { value: c, label };
        });
    };

    function applyScan(index: number, { guest }: GuestIdScanResult) {
        const opts = { shouldValidate: true, shouldDirty: true } as const;
        if (guest.fullName) setValue(`guests.${index}.fullName`, guest.fullName, opts);
        if (guest.idType) setValue(`guests.${index}.idType`, guest.idType, opts);
        if (guest.idNumber) setValue(`guests.${index}.idNumber`, guest.idNumber, opts);
        if (guest.nationality) setValue(`guests.${index}.nationality`, guest.nationality, opts);
        if (guest.birthDate) setValue(`guests.${index}.birthDate`, guest.birthDate.slice(0, 10), opts);
    }

    const onSubmit = handleSubmit(async (v) => {
        clearErrors("root");
        try {
            await submitClientForm(token, {
                consent: true,
                guests: v.guests.map(toGuest),
                ...(v.expectedArrivalTime ? { expectedArrivalTime: hhmm(v.expectedArrivalTime) } : {}),
            });
            onSubmitted();
        } catch (error) {
            const message = submitErrorMessage(error, t, (details) => {
                for (const key of Object.keys(details)) {
                    // `guests.1.idNumber`, or `guests` itself (more than the booking is for).
                    const [head, index, field] = key.split(".");
                    const path = head === "guests" && field ? `guests.${index}.${field}` : head === "guests" ? "guests.0.fullName" : head;
                    setError(path as FieldPath<Values>, { type: "server", message: t("errors.checkAnswer") });
                }
            });
            setError("root", { message });
        }
    });

    const day = (d: string) => format.dateTime(new Date(d), { dateStyle: "medium", timeZone: "UTC" });
    const facts = [
        { label: t("checkin.dates"), value: `${day(stay.startDate)} → ${day(stay.endDate)}` },
        { label: t("checkin.party"), value: t("checkin.partyValue", { adults: stay.adults, children: stay.children }) },
        ...(stay.checkInTime ? [{ label: t("checkin.checkIn"), value: t("checkin.fromTime", { time: hhmm(stay.checkInTime) }) }] : []),
        ...(stay.checkOutTime ? [{ label: t("checkin.checkOut"), value: t("checkin.byTime", { time: hhmm(stay.checkOutTime) }) }] : []),
    ];

    return (
        <form onSubmit={onSubmit} noValidate>
            <Stack gap={10}>
                <PropertyCard property={stay.property} facts={facts} />

                <Section title={t("checkin.sectionGuests")} intro={t("checkin.guestsIntro", { count: partySize })}>
                    {guests.fields.map((item, index) => {
                        const e = errors.guests?.[index];
                        return (
                            <Stack key={item.id} gap={4} borderLeft="2px solid" borderColor="secondary.500" pl={{ base: 3, md: 5 }}>
                                <Flex justify="space-between" align="center">
                                    <Text color="white" fontWeight="600">
                                        {t("checkin.guest", { n: index + 1 })}
                                    </Text>
                                    {guests.fields.length > 1 && (
                                        <Button type="button" variant="ghost" size="sm" color="whiteAlpha.700" onClick={() => guests.remove(index)}>
                                            <Iconify icon="mdi:close" w="16px" h="16px" />
                                            {t("checkin.removeGuest")}
                                        </Button>
                                    )}
                                </Flex>

                                <IdScan token={token} onRead={(r) => applyScan(index, r)} />

                                <SimpleGrid columns={{ base: 1, md: 2 }} gap={5}>
                                    <Field.Root invalid={!!e?.fullName} required>
                                        <Field.Label>
                                            {t("checkin.fullName")}
                                            <Field.RequiredIndicator />
                                        </Field.Label>
                                        <Input
                                            autoComplete={index === 0 ? "name" : "off"}
                                            maxLength={160}
                                            {...register(`guests.${index}.fullName`, {
                                                validate: (v) => (v.trim() ? true : t("errors.required")),
                                                maxLength: { value: 160, message: t("errors.tooLong", { max: 160 }) },
                                            })}
                                        />
                                        <Field.ErrorText>{e?.fullName?.message}</Field.ErrorText>
                                    </Field.Root>
                                    <Field.Root invalid={!!e?.birthDate}>
                                        <Field.Label>{t("checkin.birthDate")}</Field.Label>
                                        <Input
                                            type="date"
                                            css={{ colorScheme: "dark" }}
                                            max={todayIso()}
                                            {...register(`guests.${index}.birthDate`)}
                                        />
                                        <Field.ErrorText>{e?.birthDate?.message}</Field.ErrorText>
                                    </Field.Root>
                                    <Field.Root invalid={!!e?.idType}>
                                        <Field.Label>{t("checkin.idType")}</Field.Label>
                                        <Controller
                                            control={control}
                                            name={`guests.${index}.idType`}
                                            render={({ field }) => (
                                                <FormSelect
                                                    name={field.name}
                                                    value={field.value}
                                                    onChange={field.onChange}
                                                    onBlur={field.onBlur}
                                                    options={GUEST_ID_TYPES.map((v) => ({ value: v, label: t(`checkin.idTypes.${v}`) }))}
                                                    placeholder={t("choose")}
                                                    invalid={!!e?.idType}
                                                />
                                            )}
                                        />
                                        <Field.ErrorText>{e?.idType?.message}</Field.ErrorText>
                                    </Field.Root>
                                    <Field.Root invalid={!!e?.idNumber}>
                                        <Field.Label>{t("checkin.idNumber")}</Field.Label>
                                        <Input
                                            autoComplete="off"
                                            maxLength={40}
                                            {...register(`guests.${index}.idNumber`, {
                                                maxLength: { value: 40, message: t("errors.tooLong", { max: 40 }) },
                                            })}
                                        />
                                        <Field.ErrorText>{e?.idNumber?.message}</Field.ErrorText>
                                    </Field.Root>
                                    <Field.Root invalid={!!e?.nationality}>
                                        <Field.Label>{t("checkin.nationality")}</Field.Label>
                                        <Controller
                                            control={control}
                                            name={`guests.${index}.nationality`}
                                            render={({ field }) => (
                                                <FormSelect
                                                    name={field.name}
                                                    value={field.value}
                                                    onChange={field.onChange}
                                                    onBlur={field.onBlur}
                                                    options={nationalityOptions(nationalities[index] ?? "")}
                                                    placeholder={t("choose")}
                                                    invalid={!!e?.nationality}
                                                />
                                            )}
                                        />
                                        <Field.ErrorText>{e?.nationality?.message}</Field.ErrorText>
                                    </Field.Root>
                                </SimpleGrid>
                            </Stack>
                        );
                    })}

                    {guests.fields.length < maxGuests && (
                        <Box>
                            <Button
                                type="button"
                                variant="plain"
                                size="sm"
                                color="secondary.400"
                                px={0}
                                onClick={() => guests.append(EMPTY_GUEST)}
                            >
                                <Iconify icon="mdi:plus" w="16px" h="16px" />
                                {t("checkin.addGuest")}
                            </Button>
                        </Box>
                    )}
                </Section>

                <Section title={t("checkin.sectionArrival")}>
                    <Field.Root invalid={!!errors.expectedArrivalTime} maxW={{ md: "320px" }}>
                        <Field.Label>{t("checkin.expectedArrivalTime")}</Field.Label>
                        <Input
                            type="time"
                            css={{ colorScheme: "dark" }}
                            {...register("expectedArrivalTime", {
                                pattern: { value: /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, message: t("errors.timeInvalid") },
                            })}
                        />
                        {!errors.expectedArrivalTime && <Field.HelperText>{t("checkin.arrivalHint")}</Field.HelperText>}
                        <Field.ErrorText>{errors.expectedArrivalTime?.message}</Field.ErrorText>
                    </Field.Root>
                    <ConsentField control={control} name="consent" agency={data.agency.name} />
                </Section>

                <FormFooter
                    error={errors.root?.message}
                    submitting={isSubmitting}
                    submitLabel={t("checkin.submit")}
                    note={t("checkin.note", { agency: data.agency.name })}
                />
            </Stack>
        </form>
    );
}
