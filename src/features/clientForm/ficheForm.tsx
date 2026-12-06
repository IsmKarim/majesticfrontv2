"use client";

import { Box, Field, Input, SimpleGrid, Stack, Textarea, Wrap } from "@chakra-ui/react";
import { Controller, FormProvider, useForm, useWatch, type FieldPath } from "react-hook-form";
import { useTranslations } from "next-intl";

import FormSelect from "@/components/ui/formSelect";
import { submitClientForm } from "@/services/catalogue.browser";
import type {
    CatalogueAmenity,
    CatalogueCategory,
    CatalogueTransactionType,
    FicheFormResponse,
    FicheRequestFields,
    FicheSubmission,
    RequestTimeframe,
} from "@/types/catalogue.type";
import ClientFields, { clientAnswers, clientDefaults, clientErrorPath, type ClientValues } from "./clientFields";
import {
    AMENITY_MESSAGE_KEY,
    CATEGORIES,
    TIMEFRAMES,
    TRANSACTION_MESSAGE_KEY,
    TRANSACTION_TYPES,
} from "./clientForm.options";
import { AMOUNT as NUMERIC, Chip, FormFooter, INTEGER, Section, submitErrorMessage, todayIso } from "./formParts";

// ── Form state ───────────────────────────────────────────────────────────────

interface RequestValues {
    transactionType: CatalogueTransactionType | "";
    categories: CatalogueCategory[];
    cities: string;
    budgetMin: string;
    budgetMax: string;
    minBedrooms: string;
    minBathrooms: string;
    minTotalArea: string;
    requiredAmenities: CatalogueAmenity[];
    isFurnished: "any" | "yes" | "no";
    when: "none" | "timeframe" | "date";
    timeframe: RequestTimeframe | "";
    targetDate: string;
    notes: string;
}

interface FormValues {
    client: ClientValues;
    request: RequestValues;
}

function initialValues(data: FicheFormResponse): FormValues {
    const r = data.request ?? {};
    return {
        client: clientDefaults(data.form.fields, data.client),
        request: {
            transactionType: r.transactionType ?? "",
            categories: r.categories ?? [],
            cities: r.cities?.join(", ") ?? "",
            budgetMin: r.budgetMin ?? "",
            budgetMax: r.budgetMax ?? "",
            minBedrooms: r.minBedrooms != null ? String(r.minBedrooms) : "",
            minBathrooms: r.minBathrooms != null ? String(r.minBathrooms) : "",
            minTotalArea: r.minTotalArea ?? "",
            requiredAmenities: r.requiredAmenities ?? [],
            isFurnished: r.isFurnished == null ? "any" : r.isFurnished ? "yes" : "no",
            when: r.timeframe ? "timeframe" : r.targetDate ? "date" : "none",
            timeframe: r.timeframe ?? "",
            targetDate: r.targetDate?.slice(0, 10) ?? "",
            notes: r.notes ?? "",
        },
    };
}

/** Only what the client actually gave — see clientAnswers. */
function toSubmission(values: FormValues, data: FicheFormResponse): FicheSubmission {
    const client = clientAnswers(data.form.fields, values.client);
    if (!data.form.includeRequest) return { client };

    const r = values.request;
    const request: FicheRequestFields = { transactionType: r.transactionType as CatalogueTransactionType };
    if (r.categories.length) request.categories = r.categories;
    const cities = r.cities.split(/[,，、]/).map((c) => c.trim()).filter(Boolean);
    if (cities.length) request.cities = cities;
    if (r.budgetMin) request.budgetMin = r.budgetMin;
    if (r.budgetMax) request.budgetMax = r.budgetMax;
    if (r.minBedrooms) request.minBedrooms = Number(r.minBedrooms);
    if (r.minBathrooms) request.minBathrooms = Number(r.minBathrooms);
    if (r.minTotalArea) request.minTotalArea = r.minTotalArea;
    if (r.requiredAmenities.length) request.requiredAmenities = r.requiredAmenities;
    if (r.isFurnished !== "any") request.isFurnished = r.isFurnished === "yes";
    if (r.when === "timeframe" && r.timeframe) request.timeframe = r.timeframe;
    if (r.when === "date" && r.targetDate) request.targetDate = r.targetDate;
    if (r.notes.trim()) request.notes = r.notes.trim();
    return { client, request };
}

// ── The form ─────────────────────────────────────────────────────────────────

export default function FicheForm({
    token,
    data,
    onSubmitted,
}: {
    token: string;
    data: FicheFormResponse;
    onSubmitted: () => void;
}) {
    const t = useTranslations("clientForm");
    const tTx = useTranslations("transactionTypes");
    const tFeat = useTranslations("properties.features");

    const { fields: shown, clientType, includeRequest } = data.form;
    const currency = data.request?.currency ?? data.agency.defaultCurrency;

    const methods = useForm<FormValues>({ defaultValues: initialValues(data), mode: "onBlur" });
    const {
        register,
        control,
        handleSubmit,
        setError,
        clearErrors,
        formState: { errors, isSubmitting },
    } = methods;
    const when = useWatch({ control, name: "request.when" });

    const required = (message = t("errors.required")) => ({ required: message });

    /** Puts the API's 422 reasons on the fields they name. */
    function showServerErrors(details: Record<string, unknown>) {
        for (const key of Object.keys(details)) {
            // Coherence checks key a client field bare (`firstName`), the body
            // parser prefixed (`client.firstName`, `client.phone.0`).
            const path = key.startsWith("request.")
                ? `request.${key.split(".")[1]}`
                : clientErrorPath("client", key.replace(/^client\./, ""));
            setError(path as FieldPath<FormValues>, { type: "server", message: t("errors.checkAnswer") });
        }
    }

    const onSubmit = handleSubmit(async (values) => {
        clearErrors("root");
        try {
            await submitClientForm(token, toSubmission(values, data));
            onSubmitted();
        } catch (error) {
            setError("root", { message: submitErrorMessage(error, t, showServerErrors) });
        }
    });

    const req = errors.request;

    return (
        <FormProvider {...methods}>
        <form onSubmit={onSubmit} noValidate>
            <Stack gap={10}>
                <ClientFields prefix="client" fields={shown} clientType={clientType} />

                {includeRequest && (
                    <Section title={t("sectionRequest")} intro={t("requestIntro")}>
                        <Field.Root invalid={!!req?.transactionType} required>
                            <Field.Label>
                                {t("request.transactionType")}
                                <Field.RequiredIndicator />
                            </Field.Label>
                            <Controller
                                control={control}
                                name="request.transactionType"
                                rules={required(t("errors.transactionRequired"))}
                                render={({ field }) => (
                                    <Wrap gap={2}>
                                        {TRANSACTION_TYPES.map((type) => (
                                            <Chip key={type} selected={field.value === type} onClick={() => field.onChange(type)}>
                                                {tTx(TRANSACTION_MESSAGE_KEY[type])}
                                            </Chip>
                                        ))}
                                    </Wrap>
                                )}
                            />
                            <Field.ErrorText>{req?.transactionType?.message}</Field.ErrorText>
                        </Field.Root>

                        <Field.Root invalid={!!req?.categories}>
                            <Field.Label>{t("request.categories")}</Field.Label>
                            <Controller
                                control={control}
                                name="request.categories"
                                render={({ field }) => (
                                    <Wrap gap={2}>
                                        {CATEGORIES.map((c) => (
                                            <Chip
                                                key={c}
                                                selected={field.value.includes(c)}
                                                onClick={() =>
                                                    field.onChange(
                                                        field.value.includes(c) ? field.value.filter((v) => v !== c) : [...field.value, c],
                                                    )
                                                }
                                            >
                                                {t(`category.${c}`)}
                                            </Chip>
                                        ))}
                                    </Wrap>
                                )}
                            />
                            <Field.ErrorText>{req?.categories?.message}</Field.ErrorText>
                        </Field.Root>

                        <Field.Root invalid={!!req?.cities}>
                            <Field.Label>{t("request.cities")}</Field.Label>
                            <Input {...register("request.cities")} placeholder={t("request.citiesPlaceholder")} />
                            <Field.HelperText>{t("request.citiesHint")}</Field.HelperText>
                            <Field.ErrorText>{req?.cities?.message}</Field.ErrorText>
                        </Field.Root>

                        <SimpleGrid columns={{ base: 1, md: 2 }} gap={5}>
                            <Field.Root invalid={!!req?.budgetMin}>
                                <Field.Label>{t("request.budgetMin", { currency })}</Field.Label>
                                <Input
                                    inputMode="decimal"
                                    {...register("request.budgetMin", {
                                        pattern: { value: NUMERIC, message: t("errors.numberInvalid") },
                                    })}
                                />
                                <Field.ErrorText>{req?.budgetMin?.message}</Field.ErrorText>
                            </Field.Root>
                            <Field.Root invalid={!!req?.budgetMax}>
                                <Field.Label>{t("request.budgetMax", { currency })}</Field.Label>
                                <Input
                                    inputMode="decimal"
                                    {...register("request.budgetMax", {
                                        pattern: { value: NUMERIC, message: t("errors.numberInvalid") },
                                        validate: (max, all) =>
                                            !max || !all.request.budgetMin || Number(max) >= Number(all.request.budgetMin)
                                                ? true
                                                : t("errors.budgetOrder"),
                                    })}
                                />
                                <Field.ErrorText>{req?.budgetMax?.message}</Field.ErrorText>
                            </Field.Root>
                        </SimpleGrid>

                        <SimpleGrid columns={{ base: 1, md: 3 }} gap={5}>
                            {(["minBedrooms", "minBathrooms", "minTotalArea"] as const).map((name) => (
                                <Field.Root key={name} invalid={!!req?.[name]}>
                                    <Field.Label>{t(`request.${name}`)}</Field.Label>
                                    <Input
                                        inputMode={name === "minTotalArea" ? "decimal" : "numeric"}
                                        {...register(`request.${name}`, {
                                            pattern: {
                                                value: name === "minTotalArea" ? NUMERIC : INTEGER,
                                                message: t("errors.numberInvalid"),
                                            },
                                        })}
                                    />
                                    <Field.ErrorText>{req?.[name]?.message}</Field.ErrorText>
                                </Field.Root>
                            ))}
                        </SimpleGrid>

                        <Field.Root>
                            <Field.Label>{t("request.amenities")}</Field.Label>
                            <Controller
                                control={control}
                                name="request.requiredAmenities"
                                render={({ field }) => (
                                    <Wrap gap={2}>
                                        {(Object.keys(AMENITY_MESSAGE_KEY) as CatalogueAmenity[]).map((a) => (
                                            <Chip
                                                key={a}
                                                selected={field.value.includes(a)}
                                                onClick={() =>
                                                    field.onChange(
                                                        field.value.includes(a) ? field.value.filter((v) => v !== a) : [...field.value, a],
                                                    )
                                                }
                                            >
                                                {tFeat(AMENITY_MESSAGE_KEY[a])}
                                            </Chip>
                                        ))}
                                    </Wrap>
                                )}
                            />
                        </Field.Root>

                        <Field.Root>
                            <Field.Label>{t("request.furnished")}</Field.Label>
                            <Controller
                                control={control}
                                name="request.isFurnished"
                                render={({ field }) => (
                                    <Wrap gap={2}>
                                        {(["any", "yes", "no"] as const).map((v) => (
                                            <Chip key={v} selected={field.value === v} onClick={() => field.onChange(v)}>
                                                {t(`request.furnished_${v}`)}
                                            </Chip>
                                        ))}
                                    </Wrap>
                                )}
                            />
                        </Field.Root>

                        <Field.Root invalid={!!req?.timeframe || !!req?.targetDate}>
                            <Field.Label>{t("request.when")}</Field.Label>
                            <Controller
                                control={control}
                                name="request.when"
                                render={({ field }) => (
                                    <Wrap gap={2}>
                                        {(["none", "timeframe", "date"] as const).map((v) => (
                                            <Chip key={v} selected={field.value === v} onClick={() => field.onChange(v)}>
                                                {t(`request.when_${v}`)}
                                            </Chip>
                                        ))}
                                    </Wrap>
                                )}
                            />
                            {when === "timeframe" && (
                                <Box mt={3} w="full">
                                    <Controller
                                        control={control}
                                        name="request.timeframe"
                                        rules={{ validate: (v) => (when !== "timeframe" || v ? true : t("errors.required")) }}
                                        render={({ field: f }) => (
                                            <FormSelect
                                                name={f.name}
                                                value={f.value}
                                                onChange={f.onChange}
                                                onBlur={f.onBlur}
                                                options={TIMEFRAMES.map((tf) => ({ value: tf, label: t(`timeframe.${tf}`) }))}
                                                placeholder={t("choose")}
                                                invalid={!!req?.timeframe}
                                                maxW={{ md: "320px" }}
                                            />
                                        )}
                                    />
                                </Box>
                            )}
                            {when === "date" && (
                                <Input
                                    mt={3}
                                    maxW={{ md: "320px" }}
                                    type="date"
                                    // The browser's own picker: ask for its dark theme so the
                                    // calendar icon and pop-up match the page.
                                    css={{ colorScheme: "dark" }}
                                    min={todayIso()}
                                    {...register("request.targetDate", { validate: (v) => (when !== "date" || v ? true : t("errors.required")) })}
                                />
                            )}
                            <Field.ErrorText>{req?.timeframe?.message ?? req?.targetDate?.message}</Field.ErrorText>
                        </Field.Root>

                        <Field.Root invalid={!!req?.notes}>
                            <Field.Label>{t("request.notes")}</Field.Label>
                            <Textarea
                                minH="120px"
                                resize="vertical"
                                placeholder={t("request.notesPlaceholder")}
                                {...register("request.notes", { maxLength: { value: 5000, message: t("errors.tooLong", { max: 5000 }) } })}
                            />
                            <Field.ErrorText>{req?.notes?.message}</Field.ErrorText>
                        </Field.Root>
                    </Section>
                )}

                <FormFooter
                    error={errors.root?.message}
                    submitting={isSubmitting}
                    submitLabel={t("submit")}
                    note={t("privacyNote", { agency: data.agency.name })}
                />
            </Stack>
        </form>
        </FormProvider>
    );
}
