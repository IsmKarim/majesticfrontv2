"use client";

import type { ReactNode } from "react";
import { Alert, Box, Button, Checkbox, Field, Flex, Stack, Text } from "@chakra-ui/react";
import { Controller, type Control, type FieldValues, type Path } from "react-hook-form";
import { useTranslations } from "next-intl";

import Iconify from "@/components/ui/iconify";
import { PublicApiError } from "@/services/catalogue.browser";
import type { ClientFormProperty } from "@/types/catalogue.type";

/**
 * Pieces every client-form kind shares: the look of a section, a tap-sized
 * choice, the consent box, the submit footer, and how a refused submission
 * is told to the client.
 */

/** A toggle used for single and multiple choices alike — large enough to tap. */
export function Chip({ selected, onClick, children }: { selected: boolean; onClick: () => void; children: ReactNode }) {
    return (
        <Button
            type="button"
            size="sm"
            variant="outline"
            borderRadius="full"
            onClick={onClick}
            aria-pressed={selected}
            borderColor={selected ? "secondary.500" : "whiteAlpha.300"}
            bg={selected ? "secondary.500" : "transparent"}
            color={selected ? "brand.900" : "whiteAlpha.900"}
            _hover={{ borderColor: "secondary.400" }}
        >
            {children}
        </Button>
    );
}

export function Section({ title, intro, children }: { title: string; intro?: string; children: ReactNode }) {
    return (
        <Stack gap={5} pt={2}>
            <Box borderBottom="1px solid" borderColor="whiteAlpha.200" pb={2}>
                <Text fontSize="sm" color="secondary.500" textTransform="uppercase" letterSpacing="wide" fontWeight="600">
                    {title}
                </Text>
                {intro && (
                    <Text fontSize="sm" color="whiteAlpha.700" mt={1}>
                        {intro}
                    </Text>
                )}
            </Box>
            {children}
        </Stack>
    );
}

/** What the form is about: the property, as the client knows it, and a few facts. */
export function PropertyCard({
    property,
    facts = [],
}: {
    property: ClientFormProperty | null;
    facts?: { label: string; value: ReactNode }[];
}) {
    const t = useTranslations("clientForm");
    if (!property && !facts.length) return null;
    const place = property ? [property.neighborhood, property.city].filter(Boolean).join(", ") : "";
    return (
        <Box border="1px solid" borderColor="whiteAlpha.200" bg="whiteAlpha.50" p={{ base: 4, md: 5 }}>
            {property && (
                <Flex gap={3} align="flex-start">
                    <Iconify icon="mdi:home-city-outline" w="22px" h="22px" color="var(--chakra-colors-secondary-500)" />
                    <Stack gap={0.5}>
                        <Text color="white" fontWeight="600">
                            {property.title || (property.category ? t(`category.${property.category}`) : property.propertyRef)}
                        </Text>
                        <Text fontSize="sm" color="whiteAlpha.700">
                            {[place, t("reference", { ref: property.propertyRef })].filter(Boolean).join(" · ")}
                        </Text>
                    </Stack>
                </Flex>
            )}
            {facts.length > 0 && (
                <Flex wrap="wrap" gap={{ base: 4, md: 8 }} mt={property ? 4 : 0}>
                    {facts.map((f) => (
                        <Stack key={f.label} gap={0}>
                            <Text fontSize="xs" color="whiteAlpha.600" textTransform="uppercase" letterSpacing="wide">
                                {f.label}
                            </Text>
                            <Text color="white">{f.value}</Text>
                        </Stack>
                    ))}
                </Flex>
            )}
        </Box>
    );
}

/** The loi 09-08 agreement a form with identity papers or income needs (`consent: true`). */
export function ConsentField<T extends FieldValues>({
    control,
    name,
    agency,
}: {
    control: Control<T>;
    name: Path<T>;
    agency: string;
}) {
    const t = useTranslations("clientForm");
    return (
        <Controller
            control={control}
            name={name}
            rules={{ validate: (v) => (v === true ? true : t("errors.consentRequired")) }}
            render={({ field, fieldState }) => (
                <Field.Root invalid={!!fieldState.error}>
                    <Checkbox.Root
                        checked={field.value === true}
                        onCheckedChange={(e) => field.onChange(e.checked === true)}
                        onBlur={field.onBlur}
                        alignItems="flex-start"
                    >
                        <Checkbox.HiddenInput name={field.name} />
                        <Checkbox.Control
                            mt={0.5}
                            borderColor="whiteAlpha.500"
                            color="brand.900"
                            _checked={{ bg: "secondary.500", borderColor: "secondary.500" }}
                        />
                        <Checkbox.Label fontSize="sm" color="whiteAlpha.800" fontWeight="normal">
                            {t("consent", { agency })}
                        </Checkbox.Label>
                    </Checkbox.Root>
                    <Field.ErrorText>{fieldState.error?.message}</Field.ErrorText>
                </Field.Root>
            )}
        />
    );
}

/** The refusal message under the form, the submit button and the privacy line. */
export function FormFooter({
    error,
    submitting,
    submitLabel,
    note,
}: {
    error?: string;
    submitting: boolean;
    submitLabel: string;
    note: string;
}) {
    const t = useTranslations("clientForm");
    return (
        <>
            {error && (
                <Alert.Root status="error">
                    <Alert.Indicator />
                    <Alert.Title>{error}</Alert.Title>
                </Alert.Root>
            )}
            <Box>
                <Button
                    type="submit"
                    loading={submitting}
                    loadingText={t("submitting")}
                    w={{ base: "full", md: "auto" }}
                    px={10}
                    bg="secondary.500"
                    color="brand.900"
                    fontWeight="bold"
                    textTransform="uppercase"
                    letterSpacing="widest"
                    borderRadius="0"
                    _hover={{ bg: "white" }}
                >
                    {submitLabel}
                </Button>
                <Text fontSize="xs" color="whiteAlpha.600" mt={3}>
                    {note}
                </Text>
            </Box>
        </>
    );
}

/**
 * How a refused submission reads to the client. On a 422, `onDetails` gets the
 * API's per-field reasons (keyed by the body's paths: `amount`,
 * `guests.0.fullName`, `parties.1.client.cin`) to mark the fields.
 */
export function submitErrorMessage(
    error: unknown,
    t: (key: string) => string,
    onDetails?: (details: Record<string, unknown>) => void,
): string {
    if (error instanceof PublicApiError) {
        if (error.status === 422) {
            if (error.details && onDetails) onDetails(error.details);
            return t("errors.submitInvalid");
        }
        if (error.status === 429) return t("errors.rateLimited");
        if (error.status === 410) return t("errors.linkClosed");
        if (error.status === 409) return t("errors.conflict");
    }
    return t("errors.submitFailed");
}

/** Numeric strings the API takes for money: up to 10 digits, 2 decimals. */
export const AMOUNT = /^\d{1,10}(\.\d{1,2})?$/;
export const INTEGER = /^\d+$/;

/** Today in the visitor's time zone, `YYYY-MM-DD` — the minimum of a date input. */
export function todayIso(): string {
    const d = new Date();
    return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

/** A trimmed string, or `undefined` when empty — the API refuses blanks and must not get `""`. */
export function given(value: string | null | undefined): string | undefined {
    const v = value?.trim();
    return v ? v : undefined;
}
