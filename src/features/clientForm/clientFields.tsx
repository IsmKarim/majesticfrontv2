"use client";

import { useMemo, type ReactNode } from "react";
import { Button, Field, Flex, Input, SimpleGrid, Stack } from "@chakra-ui/react";
import { Controller, get, useFieldArray, useFormContext, useWatch } from "react-hook-form";
import { useLocale, useTranslations } from "next-intl";

import FormSelect from "@/components/ui/formSelect";
import Iconify from "@/components/ui/iconify";
import type { ClientType, FicheClientField, FicheClientFields } from "@/types/catalogue.type";
import { COUNTRIES, LEGAL_FORMS, MARITAL_STATUSES, SEXES } from "./clientForm.options";
import { Section } from "./formParts";

/**
 * A client's fiche fields — the ones the API lists for their kind, grouped
 * into sections. Used by the FICHE form (one client, under `client`) and the
 * MANDATE_DETAILS form (one per party, under `parties.N.client`): it reads and
 * writes its values through the surrounding <FormProvider> at `prefix`.
 */

/** Every text field as a string ("" = not given); phones as a list for useFieldArray. */
export type ClientValues = Record<Exclude<FicheClientField, "phone">, string> & { phone: { value: string }[] };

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

/** The form's starting values for the fields shown. */
export function clientDefaults(fields: FicheClientField[], client: FicheClientFields): ClientValues {
    const values = {} as ClientValues;
    for (const field of fields) {
        if (field === "phone") continue;
        values[field] = (client[field] as string | null | undefined) ?? "";
    }
    const phones = client.phone?.filter(Boolean) ?? [];
    values.phone = (phones.length ? phones : [""]).map((value) => ({ value }));
    return values;
}

/**
 * Only what the client actually gave. An empty field is left out rather than
 * sent as "" — the API would refuse a blank name, and must not overwrite a
 * value on file with nothing.
 */
export function clientAnswers(fields: FicheClientField[], values: ClientValues): FicheClientFields {
    const client: FicheClientFields = {};
    for (const field of fields) {
        if (field === "phone") {
            const phones = values.phone.map((p) => p.value.trim()).filter(Boolean);
            if (phones.length) client.phone = phones;
            continue;
        }
        const value = values[field].trim();
        if (value) (client as Record<string, string>)[field] = field === "country" ? value.toUpperCase() : value;
    }
    return client;
}

/**
 * The form path an API reason names, under `prefix`: `phone` / `phone.0`
 * mark the first number, any other field itself.
 */
export function clientErrorPath(prefix: string, field: string): string {
    const name = field.split(".")[0];
    return name === "phone" ? `${prefix}.phone.0.value` : `${prefix}.${name}`;
}

export default function ClientFields({
    prefix,
    fields: shown,
    clientType,
    autoComplete = true,
}: {
    prefix: string;
    fields: FicheClientField[];
    clientType: ClientType;
    /** Off when the fields are someone else's (a co-owner): the browser would fill in the visitor's own. */
    autoComplete?: boolean;
}) {
    const t = useTranslations("clientForm");
    const locale = useLocale();
    const {
        register,
        control,
        formState: { errors },
    } = useFormContext();
    const isCompany = clientType === "COMPANY";
    const phones = useFieldArray({ control, name: `${prefix}.phone` });
    const country = useWatch({ control, name: `${prefix}.country` }) as string | undefined;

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

    const errorAt = (path: string): string | undefined => get(errors, path)?.message;
    const isRequired = (field: FicheClientField) =>
        (!isCompany && (field === "firstName" || field === "lastName")) || (isCompany && field === "companyName");

    /** Client-side checks mirror the API's, so most mistakes never reach it. */
    function rulesFor(field: FicheClientField) {
        const max = MAX_LENGTH[field];
        return {
            ...(max ? { maxLength: { value: max, message: t("errors.tooLong", { max }) } } : {}),
            ...(isRequired(field) ? { required: t("errors.required") } : {}),
            ...(field === "email"
                ? { pattern: { value: /^[^\s@]+@[^\s@]+\.[^\s@]+$/, message: t("errors.emailInvalid") } }
                : {}),
            ...(field === "website"
                ? { pattern: { value: /^(https?:\/\/)?[^\s.]+\.[^\s]{2,}$/i, message: t("errors.websiteInvalid") } }
                : {}),
        };
    }

    function clientInput(field: Exclude<FicheClientField, "phone">) {
        const name = `${prefix}.${field}`;
        const error = errorAt(name);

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
                    name={name}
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
                    {...register(name, rulesFor(field))}
                    type={field === "email" ? "email" : field === "website" ? "url" : "text"}
                    autoComplete={autoComplete ? AUTOCOMPLETE[field] : "off"}
                    maxLength={MAX_LENGTH[field]}
                />
            );
        }

        return (
            <Field.Root key={field} invalid={!!error} required={isRequired(field)}>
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
        const phoneErrors = get(errors, `${prefix}.phone`);
        const message: string | undefined =
            (Array.isArray(phoneErrors) ? phoneErrors.find((p) => p?.value)?.value?.message : undefined) ??
            phoneErrors?.message;
        return (
            <Field.Root key="phone" invalid={!!phoneErrors} required>
                <Field.Label>
                    {t("fields.phone")}
                    <Field.RequiredIndicator />
                </Field.Label>
                <Stack gap={2} w="full">
                    {phones.fields.map((item, index) => (
                        <Flex key={item.id} gap={2}>
                            <Input
                                type="tel"
                                autoComplete={autoComplete && index === 0 ? "tel" : "off"}
                                placeholder="+212 6 12 34 56 78"
                                {...register(`${prefix}.phone.${index}.value`, {
                                    ...(index === 0 ? { required: t("errors.phoneRequired") } : {}),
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
                <Field.ErrorText>{message}</Field.ErrorText>
            </Field.Root>
        );
    }

    return (
        <>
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
        </>
    );
}
