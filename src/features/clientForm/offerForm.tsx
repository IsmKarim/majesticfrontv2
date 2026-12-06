"use client";

import { Field, Input, SimpleGrid, Stack, Textarea, Wrap } from "@chakra-ui/react";
import { Controller, useForm, type FieldPath } from "react-hook-form";
import { useFormatter, useTranslations } from "next-intl";

import { submitClientForm } from "@/services/catalogue.browser";
import type { OfferFinancing, OfferFormResponse } from "@/types/catalogue.type";
import { AMOUNT, Chip, FormFooter, PropertyCard, Section, given, submitErrorMessage, todayIso } from "./formParts";

const FINANCING: OfferFinancing[] = ["CASH", "LOAN", "MIXED"];

interface Values {
    amount: string;
    financing: OfferFinancing | "";
    conditions: string;
    validUntil: string;
}

/**
 * OFFER — a buyer makes an offer on a property for sale. It is held for the
 * advisor, who reviews it before it goes to the owner: nothing binds yet.
 */
export default function OfferForm({
    token,
    data,
    onSubmitted,
}: {
    token: string;
    data: OfferFormResponse;
    onSubmitted: () => void;
}) {
    const t = useTranslations("clientForm");
    const format = useFormatter();
    const { currency } = data;
    const money = (amount: string) =>
        format.number(Number(amount), { style: "currency", currency, maximumFractionDigits: 0 });

    const {
        register,
        control,
        handleSubmit,
        setError,
        clearErrors,
        formState: { errors, isSubmitting },
    } = useForm<Values>({ defaultValues: { amount: "", financing: "", conditions: "", validUntil: "" }, mode: "onBlur" });

    const onSubmit = handleSubmit(async (v) => {
        clearErrors("root");
        try {
            await submitClientForm(token, {
                amount: v.amount.replace(/\s/g, ""),
                ...(v.financing ? { financing: v.financing } : {}),
                ...(given(v.conditions) ? { conditions: given(v.conditions) } : {}),
                ...(v.validUntil ? { validUntil: v.validUntil } : {}),
            });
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

    return (
        <form onSubmit={onSubmit} noValidate>
            <Stack gap={10}>
                <PropertyCard
                    property={data.property}
                    facts={[{ label: t("offer.askingPrice"), value: data.askingPrice ? money(data.askingPrice) : t("offer.onRequest") }]}
                />

                <Section title={t("offer.section")} intro={t("offer.sectionIntro")}>
                    <SimpleGrid columns={{ base: 1, md: 2 }} gap={5}>
                        <Field.Root invalid={!!errors.amount} required>
                            <Field.Label>
                                {t("offer.amount", { currency })}
                                <Field.RequiredIndicator />
                            </Field.Label>
                            <Input
                                inputMode="decimal"
                                placeholder="2100000"
                                {...register("amount", {
                                    required: t("errors.required"),
                                    // "2 100 000" is how people write it: spaces are dropped before checking and sending.
                                    validate: (raw) => {
                                        const v = raw.replace(/\s/g, "");
                                        if (!AMOUNT.test(v)) return t("errors.numberInvalid");
                                        return Number(v) > 0 ? true : t("errors.amountPositive");
                                    },
                                })}
                            />
                            <Field.ErrorText>{errors.amount?.message}</Field.ErrorText>
                        </Field.Root>

                        <Field.Root invalid={!!errors.validUntil}>
                            <Field.Label>{t("offer.validUntil")}</Field.Label>
                            <Input
                                type="date"
                                css={{ colorScheme: "dark" }}
                                min={todayIso()}
                                {...register("validUntil", {
                                    validate: (v) => (!v || v >= todayIso() ? true : t("errors.dateInPast")),
                                })}
                            />
                            {!errors.validUntil && <Field.HelperText>{t("offer.validUntilHint")}</Field.HelperText>}
                            <Field.ErrorText>{errors.validUntil?.message}</Field.ErrorText>
                        </Field.Root>
                    </SimpleGrid>

                    <Field.Root>
                        <Field.Label>{t("offer.financing")}</Field.Label>
                        <Controller
                            control={control}
                            name="financing"
                            render={({ field }) => (
                                <Wrap gap={2}>
                                    {FINANCING.map((v) => (
                                        <Chip key={v} selected={field.value === v} onClick={() => field.onChange(field.value === v ? "" : v)}>
                                            {t(`offer.financings.${v}`)}
                                        </Chip>
                                    ))}
                                </Wrap>
                            )}
                        />
                    </Field.Root>

                    <Field.Root invalid={!!errors.conditions}>
                        <Field.Label>{t("offer.conditions")}</Field.Label>
                        <Textarea
                            minH="120px"
                            resize="vertical"
                            placeholder={t("offer.conditionsPlaceholder")}
                            {...register("conditions", { maxLength: { value: 2000, message: t("errors.tooLong", { max: 2000 }) } })}
                        />
                        <Field.ErrorText>{errors.conditions?.message}</Field.ErrorText>
                    </Field.Root>
                </Section>

                <FormFooter
                    error={errors.root?.message}
                    submitting={isSubmitting}
                    submitLabel={t("offer.submit")}
                    note={t("offer.note", { agency: data.agency.name })}
                />
            </Stack>
        </form>
    );
}
