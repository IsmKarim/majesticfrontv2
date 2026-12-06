"use client";

import { Field, Input, SimpleGrid, Stack, Textarea, Wrap } from "@chakra-ui/react";
import { Controller, useForm, useWatch, type FieldPath } from "react-hook-form";
import { useFormatter, useTranslations } from "next-intl";

import FormSelect from "@/components/ui/formSelect";
import { submitClientForm } from "@/services/catalogue.browser";
import type { EmploymentStatus, RentalApplicationFormResponse, RentalApplicationSubmission } from "@/types/catalogue.type";
import { EMPLOYMENT_STATUSES } from "./clientForm.options";
import { AMOUNT, Chip, ConsentField, FormFooter, INTEGER, PropertyCard, Section, given, submitErrorMessage, todayIso } from "./formParts";

interface Values {
    moveInDate: string;
    durationMonths: string;
    adults: string;
    children: string;
    employmentStatus: EmploymentStatus | "";
    employer: string;
    jobTitle: string;
    monthlyIncome: string;
    hasGuarantor: "yes" | "no" | "";
    guarantorName: string;
    guarantorPhone: string;
    guarantorRelation: string;
    guarantorMonthlyIncome: string;
    message: string;
    consent: boolean;
}

function toSubmission(v: Values): RentalApplicationSubmission {
    const body: RentalApplicationSubmission = { consent: true };
    if (v.moveInDate) body.moveInDate = v.moveInDate;
    if (v.durationMonths) body.durationMonths = Number(v.durationMonths);
    if (v.adults) body.adults = Number(v.adults);
    if (v.children) body.children = Number(v.children);
    if (v.employmentStatus) body.employmentStatus = v.employmentStatus;
    if (given(v.employer)) body.employer = given(v.employer);
    if (given(v.jobTitle)) body.jobTitle = given(v.jobTitle);
    if (given(v.monthlyIncome)) body.monthlyIncome = v.monthlyIncome.replace(/\s/g, "");
    if (v.hasGuarantor) body.hasGuarantor = v.hasGuarantor === "yes";
    // A garant's details are refused without `hasGuarantor: true` (422).
    if (v.hasGuarantor === "yes") {
        body.guarantorName = v.guarantorName.trim();
        body.guarantorPhone = v.guarantorPhone.trim();
        if (given(v.guarantorRelation)) body.guarantorRelation = given(v.guarantorRelation);
        if (given(v.guarantorMonthlyIncome)) body.guarantorMonthlyIncome = v.guarantorMonthlyIncome.replace(/\s/g, "");
    }
    if (given(v.message)) body.message = given(v.message);
    return body;
}

/**
 * RENTAL_APPLICATION — a known client applies to rent a listing: when, for
 * how long, their situation and a garant. Their identity is already on file,
 * so only the application is asked. The rent's currency is the listing's.
 */
export default function RentalApplicationForm({
    token,
    data,
    onSubmitted,
}: {
    token: string;
    data: RentalApplicationFormResponse;
    onSubmitted: () => void;
}) {
    const t = useTranslations("clientForm");
    const format = useFormatter();
    const { listing } = data;
    const currency = listing.currency;
    const money = (amount: string) =>
        format.number(Number(amount), { style: "currency", currency, maximumFractionDigits: 0 });

    const {
        register,
        control,
        handleSubmit,
        setError,
        clearErrors,
        formState: { errors, isSubmitting },
    } = useForm<Values>({
        defaultValues: {
            moveInDate: listing.availableFrom && listing.availableFrom.slice(0, 10) > todayIso() ? listing.availableFrom.slice(0, 10) : "",
            durationMonths: "",
            adults: "1",
            children: "",
            employmentStatus: "",
            employer: "",
            jobTitle: data.prefill.jobTitle ?? "",
            monthlyIncome: "",
            hasGuarantor: "",
            guarantorName: "",
            guarantorPhone: "",
            guarantorRelation: "",
            guarantorMonthlyIncome: "",
            message: "",
            consent: false,
        },
        mode: "onBlur",
    });
    const hasGuarantor = useWatch({ control, name: "hasGuarantor" });

    const maxLength = (max: number) => ({ maxLength: { value: max, message: t("errors.tooLong", { max }) } });
    const amount = {
        validate: (raw: string) => {
            const v = raw.replace(/\s/g, "");
            return !v || AMOUNT.test(v) ? true : t("errors.numberInvalid");
        },
    };
    const intBetween = (min: number, max: number) => ({
        validate: (raw: string) => {
            const v = raw.trim();
            if (!v) return true;
            if (!INTEGER.test(v)) return t("errors.numberInvalid");
            const n = Number(v);
            return n >= min && n <= max ? true : t("errors.between", { min, max });
        },
    });

    const onSubmit = handleSubmit(async (v) => {
        clearErrors("root");
        try {
            await submitClientForm(token, toSubmission(v));
            onSubmitted();
        } catch (error) {
            const message = submitErrorMessage(error, t, (details) => {
                for (const key of Object.keys(details)) {
                    setError(key.split(".")[0] as FieldPath<Values>, { type: "server", message: t("errors.checkAnswer") });
                }
            });
            setError("root", { message });
        }
    });

    const facts = [
        ...(listing.monthlyRent ? [{ label: t("rental.monthlyRent"), value: money(listing.monthlyRent) }] : []),
        ...(listing.deposit ? [{ label: t("rental.deposit"), value: money(listing.deposit) }] : []),
        ...(listing.availableFrom
            ? [{ label: t("rental.availableFrom"), value: format.dateTime(new Date(listing.availableFrom), { dateStyle: "long", timeZone: "UTC" }) }]
            : []),
    ];

    return (
        <form onSubmit={onSubmit} noValidate>
            <Stack gap={10}>
                <PropertyCard property={listing.property} facts={facts} />

                <Section title={t("rental.sectionStay")}>
                    <SimpleGrid columns={{ base: 1, md: 2 }} gap={5}>
                        <Field.Root invalid={!!errors.moveInDate}>
                            <Field.Label>{t("rental.moveInDate")}</Field.Label>
                            <Input type="date" css={{ colorScheme: "dark" }} min={todayIso()} {...register("moveInDate")} />
                            <Field.ErrorText>{errors.moveInDate?.message}</Field.ErrorText>
                        </Field.Root>
                        <Field.Root invalid={!!errors.durationMonths}>
                            <Field.Label>{t("rental.durationMonths")}</Field.Label>
                            <Input inputMode="numeric" {...register("durationMonths", intBetween(1, 120))} />
                            <Field.ErrorText>{errors.durationMonths?.message}</Field.ErrorText>
                        </Field.Root>
                        <Field.Root invalid={!!errors.adults}>
                            <Field.Label>{t("rental.adults")}</Field.Label>
                            <Input inputMode="numeric" {...register("adults", intBetween(1, 20))} />
                            <Field.ErrorText>{errors.adults?.message}</Field.ErrorText>
                        </Field.Root>
                        <Field.Root invalid={!!errors.children}>
                            <Field.Label>{t("rental.children")}</Field.Label>
                            <Input inputMode="numeric" {...register("children", intBetween(0, 20))} />
                            <Field.ErrorText>{errors.children?.message}</Field.ErrorText>
                        </Field.Root>
                    </SimpleGrid>
                </Section>

                <Section title={t("rental.sectionSituation")} intro={t("rental.situationIntro")}>
                    <SimpleGrid columns={{ base: 1, md: 2 }} gap={5}>
                        <Field.Root invalid={!!errors.employmentStatus}>
                            <Field.Label>{t("rental.employmentStatus")}</Field.Label>
                            <Controller
                                control={control}
                                name="employmentStatus"
                                render={({ field }) => (
                                    <FormSelect
                                        name={field.name}
                                        value={field.value}
                                        onChange={field.onChange}
                                        onBlur={field.onBlur}
                                        options={EMPLOYMENT_STATUSES.map((s) => ({ value: s, label: t(`rental.employment.${s}`) }))}
                                        placeholder={t("choose")}
                                        invalid={!!errors.employmentStatus}
                                    />
                                )}
                            />
                            <Field.ErrorText>{errors.employmentStatus?.message}</Field.ErrorText>
                        </Field.Root>
                        <Field.Root invalid={!!errors.monthlyIncome}>
                            <Field.Label>{t("rental.monthlyIncome", { currency })}</Field.Label>
                            <Input inputMode="decimal" {...register("monthlyIncome", amount)} />
                            {!errors.monthlyIncome && <Field.HelperText>{t("rental.monthlyIncomeHint")}</Field.HelperText>}
                            <Field.ErrorText>{errors.monthlyIncome?.message}</Field.ErrorText>
                        </Field.Root>
                        <Field.Root invalid={!!errors.employer}>
                            <Field.Label>{t("rental.employer")}</Field.Label>
                            <Input autoComplete="organization" {...register("employer", maxLength(160))} />
                            <Field.ErrorText>{errors.employer?.message}</Field.ErrorText>
                        </Field.Root>
                        <Field.Root invalid={!!errors.jobTitle}>
                            <Field.Label>{t("rental.jobTitle")}</Field.Label>
                            <Input autoComplete="organization-title" {...register("jobTitle", maxLength(120))} />
                            <Field.ErrorText>{errors.jobTitle?.message}</Field.ErrorText>
                        </Field.Root>
                    </SimpleGrid>
                </Section>

                <Section title={t("rental.sectionGuarantor")} intro={t("rental.guarantorIntro")}>
                    <Field.Root>
                        <Field.Label>{t("rental.hasGuarantor")}</Field.Label>
                        <Controller
                            control={control}
                            name="hasGuarantor"
                            render={({ field }) => (
                                <Wrap gap={2}>
                                    {(["yes", "no"] as const).map((v) => (
                                        <Chip key={v} selected={field.value === v} onClick={() => field.onChange(v)}>
                                            {t(`rental.guarantor_${v}`)}
                                        </Chip>
                                    ))}
                                </Wrap>
                            )}
                        />
                    </Field.Root>
                    {hasGuarantor === "yes" && (
                        <SimpleGrid columns={{ base: 1, md: 2 }} gap={5}>
                            <Field.Root invalid={!!errors.guarantorName} required>
                                <Field.Label>
                                    {t("rental.guarantorName")}
                                    <Field.RequiredIndicator />
                                </Field.Label>
                                <Input
                                    autoComplete="off"
                                    {...register("guarantorName", {
                                        validate: (v) => (hasGuarantor !== "yes" || v.trim() ? true : t("errors.required")),
                                        ...maxLength(160),
                                    })}
                                />
                                <Field.ErrorText>{errors.guarantorName?.message}</Field.ErrorText>
                            </Field.Root>
                            <Field.Root invalid={!!errors.guarantorPhone} required>
                                <Field.Label>
                                    {t("rental.guarantorPhone")}
                                    <Field.RequiredIndicator />
                                </Field.Label>
                                <Input
                                    type="tel"
                                    autoComplete="off"
                                    {...register("guarantorPhone", {
                                        validate: (v) => {
                                            if (hasGuarantor !== "yes") return true;
                                            if (!v.trim()) return t("errors.required");
                                            return /^[0-9+\s\-().]{6,30}$/.test(v.trim()) ? true : t("errors.phoneInvalid");
                                        },
                                    })}
                                />
                                <Field.ErrorText>{errors.guarantorPhone?.message}</Field.ErrorText>
                            </Field.Root>
                            <Field.Root invalid={!!errors.guarantorRelation}>
                                <Field.Label>{t("rental.guarantorRelation")}</Field.Label>
                                <Input
                                    placeholder={t("rental.guarantorRelationPlaceholder")}
                                    {...register("guarantorRelation", maxLength(80))}
                                />
                                <Field.ErrorText>{errors.guarantorRelation?.message}</Field.ErrorText>
                            </Field.Root>
                            <Field.Root invalid={!!errors.guarantorMonthlyIncome}>
                                <Field.Label>{t("rental.guarantorMonthlyIncome", { currency })}</Field.Label>
                                <Input inputMode="decimal" {...register("guarantorMonthlyIncome", amount)} />
                                <Field.ErrorText>{errors.guarantorMonthlyIncome?.message}</Field.ErrorText>
                            </Field.Root>
                        </SimpleGrid>
                    )}
                </Section>

                <Section title={t("rental.sectionMessage")}>
                    <Field.Root invalid={!!errors.message}>
                        <Field.Label>{t("rental.message")}</Field.Label>
                        <Textarea
                            minH="120px"
                            resize="vertical"
                            placeholder={t("rental.messagePlaceholder")}
                            {...register("message", maxLength(2000))}
                        />
                        <Field.ErrorText>{errors.message?.message}</Field.ErrorText>
                    </Field.Root>
                    <ConsentField control={control} name="consent" agency={data.agency.name} />
                </Section>

                <FormFooter
                    error={errors.root?.message}
                    submitting={isSubmitting}
                    submitLabel={t("rental.submit")}
                    note={t("privacyNote", { agency: data.agency.name })}
                />
            </Stack>
        </form>
    );
}
