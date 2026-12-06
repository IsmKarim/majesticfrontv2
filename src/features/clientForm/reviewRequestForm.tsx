"use client";

import { Button, Field, Flex, Input, SimpleGrid, Stack, Textarea } from "@chakra-ui/react";
import { Controller, useForm, useWatch, type FieldPath } from "react-hook-form";
import { useLocale, useTranslations } from "next-intl";

import Iconify from "@/components/ui/iconify";
import { toCatalogueLanguage } from "@/i18n/locales";
import { submitClientForm } from "@/services/catalogue.browser";
import type { ReviewRequestFormResponse } from "@/types/catalogue.type";
import { TRANSACTION_MESSAGE_KEY } from "./clientForm.options";
import { FormFooter, PropertyCard, Section, given, submitErrorMessage } from "./formParts";

const MAX_BODY = 2000;

interface Values {
    rating: number;
    body: string;
    authorName: string;
    authorCity: string;
}

/** Five stars; tapping the chosen one again clears it (a rating is optional). */
function Stars({ value, onChange }: { value: number; onChange: (v: number) => void }) {
    const t = useTranslations("clientForm");
    return (
        <Flex gap={1} role="radiogroup" aria-label={t("review.rating")}>
            {[1, 2, 3, 4, 5].map((n) => (
                <Button
                    key={n}
                    type="button"
                    variant="plain"
                    p={1}
                    minW="auto"
                    role="radio"
                    aria-checked={value === n}
                    aria-label={t("review.stars", { count: n })}
                    onClick={() => onChange(value === n ? 0 : n)}
                >
                    <Iconify
                        icon={n <= value ? "mdi:star" : "mdi:star-outline"}
                        w="32px"
                        h="32px"
                        color={n <= value ? "var(--chakra-colors-secondary-500)" : "var(--chakra-colors-whiteAlpha-500)"}
                    />
                </Button>
            ))}
        </Flex>
    );
}

/**
 * REVIEW_REQUEST — after a deal is won, the client reviews the agency. It
 * arrives as a testimonial waiting for the agency's approval, written in the
 * language the client is reading the site in.
 */
export default function ReviewRequestForm({
    token,
    data,
    onSubmitted,
}: {
    token: string;
    data: ReviewRequestFormResponse;
    onSubmitted: () => void;
}) {
    const t = useTranslations("clientForm");
    const tTx = useTranslations("transactionTypes");
    const locale = useLocale();

    const {
        register,
        control,
        handleSubmit,
        setError,
        clearErrors,
        formState: { errors, isSubmitting },
    } = useForm<Values>({
        defaultValues: { rating: 0, body: "", authorName: data.suggestedAuthorName ?? "", authorCity: "" },
        mode: "onBlur",
    });
    const body = useWatch({ control, name: "body" });

    const onSubmit = handleSubmit(async (v) => {
        clearErrors("root");
        try {
            await submitClientForm(token, {
                authorName: v.authorName.trim(),
                ...(given(v.authorCity) ? { authorCity: given(v.authorCity) } : {}),
                ...(v.rating ? { rating: v.rating } : {}),
                body: v.body.trim(),
                language: toCatalogueLanguage(locale),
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
                    facts={
                        data.transactionType
                            ? [{ label: t("review.deal"), value: tTx(TRANSACTION_MESSAGE_KEY[data.transactionType]) }]
                            : []
                    }
                />

                <Section title={t("review.section")}>
                    <Field.Root>
                        <Field.Label>{t("review.rating")}</Field.Label>
                        <Controller
                            control={control}
                            name="rating"
                            render={({ field }) => <Stars value={field.value} onChange={field.onChange} />}
                        />
                    </Field.Root>

                    <Field.Root invalid={!!errors.body} required>
                        <Field.Label>
                            {t("review.body")}
                            <Field.RequiredIndicator />
                        </Field.Label>
                        <Textarea
                            minH="160px"
                            resize="vertical"
                            maxLength={MAX_BODY}
                            placeholder={t("review.bodyPlaceholder")}
                            {...register("body", {
                                validate: (v) => (v.trim() ? true : t("errors.required")),
                                maxLength: { value: MAX_BODY, message: t("errors.tooLong", { max: MAX_BODY }) },
                            })}
                        />
                        {!errors.body && (
                            <Field.HelperText>{t("review.length", { count: body.length, max: MAX_BODY })}</Field.HelperText>
                        )}
                        <Field.ErrorText>{errors.body?.message}</Field.ErrorText>
                    </Field.Root>

                    <SimpleGrid columns={{ base: 1, md: 2 }} gap={5}>
                        <Field.Root invalid={!!errors.authorName} required>
                            <Field.Label>
                                {t("review.authorName")}
                                <Field.RequiredIndicator />
                            </Field.Label>
                            <Input
                                autoComplete="name"
                                maxLength={80}
                                {...register("authorName", {
                                    validate: (v) => (v.trim() ? true : t("errors.required")),
                                    maxLength: { value: 80, message: t("errors.tooLong", { max: 80 }) },
                                })}
                            />
                            {!errors.authorName && <Field.HelperText>{t("review.authorNameHint")}</Field.HelperText>}
                            <Field.ErrorText>{errors.authorName?.message}</Field.ErrorText>
                        </Field.Root>
                        <Field.Root invalid={!!errors.authorCity}>
                            <Field.Label>{t("review.authorCity")}</Field.Label>
                            <Input
                                maxLength={80}
                                placeholder={t("review.authorCityPlaceholder")}
                                {...register("authorCity", { maxLength: { value: 80, message: t("errors.tooLong", { max: 80 }) } })}
                            />
                            <Field.ErrorText>{errors.authorCity?.message}</Field.ErrorText>
                        </Field.Root>
                    </SimpleGrid>
                </Section>

                <FormFooter
                    error={errors.root?.message}
                    submitting={isSubmitting}
                    submitLabel={t("review.submit")}
                    note={t("review.note", { agency: data.agency.name })}
                />
            </Stack>
        </form>
    );
}
