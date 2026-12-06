"use client";

import { Field, Stack, Textarea, Wrap } from "@chakra-ui/react";
import { Controller, useForm, type FieldPath } from "react-hook-form";
import { useFormatter, useTranslations } from "next-intl";

import { submitClientForm } from "@/services/catalogue.browser";
import type { PriceFeedback, ViewingFeedbackFormResponse, ViewingInterest } from "@/types/catalogue.type";
import { Chip, FormFooter, PropertyCard, Section, given, submitErrorMessage } from "./formParts";

const INTERESTS: ViewingInterest[] = ["HIGH", "MEDIUM", "LOW", "NONE"];
const PRICE_FEEDBACK: PriceFeedback[] = ["GOOD_VALUE", "FAIR", "TOO_HIGH"];

interface Values {
    interest: ViewingInterest | "";
    priceFeedback: PriceFeedback | "";
    feedback: string;
}

/** VIEWING_FEEDBACK — what the visitor thought of a visit that took place. */
export default function ViewingFeedbackForm({
    token,
    data,
    onSubmitted,
}: {
    token: string;
    data: ViewingFeedbackFormResponse;
    onSubmitted: () => void;
}) {
    const t = useTranslations("clientForm");
    const format = useFormatter();
    const before = data.answers;

    const {
        register,
        control,
        handleSubmit,
        setError,
        clearErrors,
        formState: { errors, isSubmitting },
    } = useForm<Values>({
        defaultValues: {
            interest: before?.interest ?? "",
            priceFeedback: before?.priceFeedback ?? "",
            feedback: before?.feedback ?? "",
        },
    });

    const onSubmit = handleSubmit(async (v) => {
        clearErrors("root");
        try {
            await submitClientForm(token, {
                interest: v.interest as ViewingInterest,
                ...(v.priceFeedback ? { priceFeedback: v.priceFeedback } : {}),
                ...(given(v.feedback) ? { feedback: given(v.feedback) } : {}),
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
                    property={data.viewing.property}
                    facts={[
                        {
                            label: t("viewing.visitedOn"),
                            value: format.dateTime(new Date(data.viewing.scheduledAt), { dateStyle: "long", timeStyle: "short" }),
                        },
                    ]}
                />

                <Section title={t("viewing.section")}>
                    <Field.Root invalid={!!errors.interest} required>
                        <Field.Label>
                            {t("viewing.interest")}
                            <Field.RequiredIndicator />
                        </Field.Label>
                        <Controller
                            control={control}
                            name="interest"
                            rules={{ required: t("errors.chooseOne") }}
                            render={({ field }) => (
                                <Wrap gap={2}>
                                    {INTERESTS.map((v) => (
                                        <Chip key={v} selected={field.value === v} onClick={() => field.onChange(v)}>
                                            {t(`viewing.interests.${v}`)}
                                        </Chip>
                                    ))}
                                </Wrap>
                            )}
                        />
                        <Field.ErrorText>{errors.interest?.message}</Field.ErrorText>
                    </Field.Root>

                    <Field.Root invalid={!!errors.priceFeedback}>
                        <Field.Label>{t("viewing.price")}</Field.Label>
                        <Controller
                            control={control}
                            name="priceFeedback"
                            render={({ field }) => (
                                <Wrap gap={2}>
                                    {PRICE_FEEDBACK.map((v) => (
                                        <Chip
                                            key={v}
                                            selected={field.value === v}
                                            // A second tap takes the answer back: it is optional.
                                            onClick={() => field.onChange(field.value === v ? "" : v)}
                                        >
                                            {t(`viewing.prices.${v}`)}
                                        </Chip>
                                    ))}
                                </Wrap>
                            )}
                        />
                        <Field.ErrorText>{errors.priceFeedback?.message}</Field.ErrorText>
                    </Field.Root>

                    <Field.Root invalid={!!errors.feedback}>
                        <Field.Label>{t("viewing.feedback")}</Field.Label>
                        <Textarea
                            minH="140px"
                            resize="vertical"
                            placeholder={t("viewing.feedbackPlaceholder")}
                            {...register("feedback", { maxLength: { value: 2000, message: t("errors.tooLong", { max: 2000 }) } })}
                        />
                        <Field.ErrorText>{errors.feedback?.message}</Field.ErrorText>
                    </Field.Root>
                </Section>

                <FormFooter
                    error={errors.root?.message}
                    submitting={isSubmitting}
                    submitLabel={t("viewing.submit")}
                    note={t("privacyNote", { agency: data.agency.name })}
                />
            </Stack>
        </form>
    );
}
