"use client";

import { useMemo, type ReactNode } from "react";
import {
    Alert,
    Box,
    Button,
    Field,
    Flex,
    Input,
    SimpleGrid,
    Stack,
    Text,
    Textarea,
    Wrap,
} from "@chakra-ui/react";
import { Controller, useFieldArray, useForm, useWatch, type FieldPath } from "react-hook-form";
import { useLocale, useTranslations } from "next-intl";

import FormSelect from "@/components/ui/formSelect";
import Iconify from "@/components/ui/iconify";
import { PublicApiError, submitClientForm } from "@/services/catalogue.browser";
import type {
    CatalogueAmenity,
    CatalogueCategory,
    CatalogueTransactionType,
    FicheClientField,
    FicheClientFields,
    FicheFormResponse,
    FicheRequestFields,
    FicheSubmission,
    RequestTimeframe,
} from "@/types/catalogue.type";
import {
    AMENITY_MESSAGE_KEY,
    CATEGORIES,
    COUNTRIES,
    LEGAL_FORMS,
    MARITAL_STATUSES,
    SEXES,
    TIMEFRAMES,
    TRANSACTION_MESSAGE_KEY,
    TRANSACTION_TYPES,
} from "./clientForm.options";

// ── Form state ───────────────────────────────────────────────────────────────

/** Every text field as a string ("" = not given); phones as a list for useFieldArray. */
type ClientValues = Record<Exclude<FicheClientField, "phone">, string> & { phone: { value: string }[] };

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

/** Validator limits, from the backend's CreateClientDto. */
const MAX_LENGTH: Partial<Record<FicheClientField, number>> = {
    firstName: 80, lastName: 80, job: 120, cin: 20, companyName: 160, tradeName: 160,
    ice: 20, rc: 30, rcCity: 80, taxId: 30, website: 200, addressLine: 200, addressCity: 80, postalCode: 20,
};

const SELECT_FIELDS = new Set<FicheClientField>(["sex", "maritalStatus", "legalForm", "country"]);

/** Groups the fields the API lists into sections, keeping its order inside each. */
const SECTIONS: { key: string; fields: FicheClientField[] }[] = [
    { key: "sectionIdentity", fields: ["firstName", "lastName", "sex", "maritalStatus", "job", "cin"] },
    { key: "sectionCompany", fields: ["companyName", "tradeName", "legalForm", "ice", "rc", "rcCity", "taxId", "website"] },
    { key: "sectionContact", fields: ["phone", "email"] },
    { key: "sectionAddress", fields: ["addressLine", "addressCity", "postalCode", "country"] },
];

const NUMERIC = /^\d+(\.\d{1,2})?$/;
const INTEGER = /^\d+$/;

function initialValues(data: FicheFormResponse): FormValues {
    const client = {} as ClientValues;
    for (const field of data.form.fields) {
        if (field === "phone") continue;
        client[field] = (data.client[field] as string | null | undefined) ?? "";
    }
    const phones = data.client.phone?.filter(Boolean) ?? [];
    client.phone = (phones.length ? phones : [""]).map((value) => ({ value }));

    const r = data.request ?? {};
    return {
        client,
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

/**
 * Only what the client actually gave. An empty field is left out rather than
 * sent as "" — the API would refuse a blank name, and must not overwrite a
 * value on file with nothing.
 */
function toSubmission(values: FormValues, data: FicheFormResponse): FicheSubmission {
    const client: FicheClientFields = {};
    for (const field of data.form.fields) {
        if (field === "phone") {
            const phones = values.client.phone.map((p) => p.value.trim()).filter(Boolean);
            if (phones.length) client.phone = phones;
            continue;
        }
        const value = values.client[field].trim();
        if (value) (client as Record<string, string>)[field] = field === "country" ? value.toUpperCase() : value;
    }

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

// ── Small pieces ─────────────────────────────────────────────────────────────

/** A toggle used for single and multiple choices alike — large enough to tap. */
function Chip({ selected, onClick, children }: { selected: boolean; onClick: () => void; children: ReactNode }) {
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

function Section({ title, intro, children }: { title: string; intro?: string; children: ReactNode }) {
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
    const locale = useLocale();

    const { fields: shown, clientType, includeRequest } = data.form;
    const isCompany = clientType === "COMPANY";
    const currency = data.request?.currency ?? data.agency.defaultCurrency;

    const {
        register,
        control,
        handleSubmit,
        setError,
        clearErrors,
        formState: { errors, isSubmitting },
    } = useForm<FormValues>({ defaultValues: initialValues(data), mode: "onBlur" });
    const phones = useFieldArray({ control, name: "client.phone" });
    const when = useWatch({ control, name: "request.when" });
    const country = useWatch({ control, name: "client.country" });

    const countryNames = useMemo(() => {
        try {
            return new Intl.DisplayNames([locale], { type: "region" });
        } catch {
            return null;
        }
    }, [locale]);
    const countryOptions = useMemo(() => {
        const codes: string[] = [...COUNTRIES];
        if (country && !codes.includes(country.toUpperCase())) codes.push(country.toUpperCase());
        return codes;
    }, [country]);

    const required = (message = t("errors.required")) => ({ required: message });

    /** Client-side checks mirror the API's, so most mistakes never reach it. */
    function rulesFor(field: FicheClientField) {
        const max = MAX_LENGTH[field];
        return {
            ...(max ? { maxLength: { value: max, message: t("errors.tooLong", { max }) } } : {}),
            ...(!isCompany && (field === "firstName" || field === "lastName") ? required() : {}),
            ...(isCompany && field === "companyName" ? required() : {}),
            ...(field === "email"
                ? { pattern: { value: /^[^\s@]+@[^\s@]+\.[^\s@]+$/, message: t("errors.emailInvalid") } }
                : {}),
            ...(field === "website"
                ? { pattern: { value: /^(https?:\/\/)?[^\s.]+\.[^\s]{2,}$/i, message: t("errors.websiteInvalid") } }
                : {}),
        };
    }

    /** Puts the API's 422 reasons on the fields they name; true when any matched. */
    function showServerErrors(details: Record<string, unknown> | undefined): boolean {
        if (!details) return false;
        let matched = false;
        for (const key of Object.keys(details)) {
            // Coherence checks key a client field bare (`firstName`), the body
            // parser prefixed (`client.firstName`, `client.phone.0`).
            const [head, name] = key.startsWith("request.")
                ? ["request", key.split(".")[1]]
                : ["client", key.replace(/^client\./, "").split(".")[0]];
            const path =
                head === "client" && name === "phone"
                    ? "client.phone.0.value"
                    : head === "request" && (name === "targetDate" || name === "timeframe")
                        ? `request.${name}`
                        : `${head}.${name}`;
            setError(path as FieldPath<FormValues>, { type: "server", message: t("errors.checkAnswer") });
            matched = true;
        }
        return matched;
    }

    const onSubmit = handleSubmit(async (values) => {
        clearErrors("root");
        try {
            await submitClientForm(token, toSubmission(values, data));
            onSubmitted();
        } catch (error) {
            if (error instanceof PublicApiError && error.status === 422) {
                showServerErrors(error.details);
                setError("root", { message: t("errors.submitInvalid") });
            } else if (error instanceof PublicApiError && error.status === 429) {
                setError("root", { message: t("errors.rateLimited") });
            } else if (error instanceof PublicApiError && error.status === 410) {
                setError("root", { message: t("errors.linkClosed") });
            } else {
                setError("root", { message: t("errors.submitFailed") });
            }
        }
    });

    function clientInput(field: Exclude<FicheClientField, "phone">) {
        const error = errors.client?.[field]?.message;
        const isRequired =
            (!isCompany && (field === "firstName" || field === "lastName")) || (isCompany && field === "companyName");

        let input: ReactNode;
        if (SELECT_FIELDS.has(field)) {
            const options: { value: string; label: string }[] =
                field === "sex"
                    ? SEXES.map((v) => ({ value: v, label: t(`sex.${v}`) }))
                    : field === "maritalStatus"
                        ? MARITAL_STATUSES.map((v) => ({ value: v, label: t(`maritalStatus.${v}`) }))
                        : field === "legalForm"
                            ? LEGAL_FORMS.map((v) => ({ value: v, label: t(`legalForm.${v}`) }))
                            : countryOptions.map((v) => ({ value: v, label: countryNames?.of(v) ?? v }));
            input = (
                <Controller
                    control={control}
                    name={`client.${field}`}
                    render={({ field: f }) => (
                        <FormSelect
                            name={f.name}
                            value={f.value}
                            onChange={f.onChange}
                            onBlur={f.onBlur}
                            options={options}
                            placeholder={t("choose")}
                            invalid={!!error}
                        />
                    )}
                />
            );
        } else {
            input = (
                <Input
                    {...register(`client.${field}`, rulesFor(field))}
                    type={field === "email" ? "email" : field === "website" ? "url" : "text"}
                    autoComplete={AUTOCOMPLETE[field]}
                    maxLength={MAX_LENGTH[field]}
                />
            );
        }

        return (
            <Field.Root key={field} invalid={!!error} required={isRequired}>
                <Field.Label>
                    {t(`fields.${field}`)}
                    <Field.RequiredIndicator />
                </Field.Label>
                {input}
                {HINTED.has(field) && !error && <Field.HelperText>{t(`hints.${field}`)}</Field.HelperText>}
                <Field.ErrorText>{error}</Field.ErrorText>
            </Field.Root>
        );
    }

    function phoneInputs() {
        return (
            <Field.Root key="phone" invalid={!!errors.client?.phone} required>
                <Field.Label>
                    {t("fields.phone")}
                    <Field.RequiredIndicator />
                </Field.Label>
                <Stack gap={2} w="full">
                    {phones.fields.map((item, index) => (
                        <Flex key={item.id} gap={2}>
                            <Input
                                type="tel"
                                autoComplete={index === 0 ? "tel" : "off"}
                                placeholder="+212 6 12 34 56 78"
                                {...register(`client.phone.${index}.value`, {
                                    ...(index === 0 ? required(t("errors.phoneRequired")) : {}),
                                    pattern: { value: /^[0-9+\s\-().]{6,30}$/, message: t("errors.phoneInvalid") },
                                })}
                            />
                            {phones.fields.length > 1 && (
                                <Button
                                    type="button"
                                    variant="ghost"
                                    color="whiteAlpha.700"
                                    aria-label={t("removePhone")}
                                    onClick={() => phones.remove(index)}
                                >
                                    <Iconify icon="mdi:close" w="18px" h="18px" />
                                </Button>
                            )}
                        </Flex>
                    ))}
                </Stack>
                {phones.fields.length < 4 && (
                    <Button
                        type="button"
                        variant="plain"
                        size="sm"
                        color="secondary.400"
                        px={0}
                        onClick={() => phones.append({ value: "" })}
                    >
                        <Iconify icon="mdi:plus" w="16px" h="16px" />
                        {t("addPhone")}
                    </Button>
                )}
                <Field.ErrorText>
                    {errors.client?.phone?.find?.((p) => p?.value)?.value?.message ?? errors.client?.phone?.message}
                </Field.ErrorText>
            </Field.Root>
        );
    }

    const req = errors.request;

    return (
        <form onSubmit={onSubmit} noValidate>
            <Stack gap={10}>
                {SECTIONS.map((section) => {
                    const fields = section.fields.filter((f) => shown.includes(f));
                    if (!fields.length) return null;
                    return (
                        <Section key={section.key} title={t(section.key)}>
                            <SimpleGrid columns={{ base: 1, md: 2 }} gap={5}>
                                {fields.map((f) => (f === "phone" ? phoneInputs() : clientInput(f)))}
                            </SimpleGrid>
                        </Section>
                    );
                })}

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
                                    min={new Date().toISOString().slice(0, 10)}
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

                {errors.root?.message && (
                    <Alert.Root status="error">
                        <Alert.Indicator />
                        <Alert.Title>{errors.root.message}</Alert.Title>
                    </Alert.Root>
                )}

                <Box>
                    <Button
                        type="submit"
                        loading={isSubmitting}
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
                        {t("submit")}
                    </Button>
                    <Text fontSize="xs" color="whiteAlpha.600" mt={3}>
                        {t("privacyNote", { agency: data.agency.name })}
                    </Text>
                </Box>
            </Stack>
        </form>
    );
}

const AUTOCOMPLETE: Partial<Record<FicheClientField, string>> = {
    firstName: "given-name",
    lastName: "family-name",
    email: "email",
    companyName: "organization",
    website: "url",
    addressLine: "street-address",
    addressCity: "address-level2",
    postalCode: "postal-code",
    job: "organization-title",
};

/** Fields whose label alone is not enough — mostly Moroccan registry numbers. */
const HINTED = new Set<FicheClientField>(["cin", "ice", "rc", "taxId"]);
