"use client";

import { Box, Field, Input, Stack, Text, Textarea, Wrap } from "@chakra-ui/react";
import { Controller, FormProvider, useForm, type FieldPath } from "react-hook-form";
import { useTranslations } from "next-intl";

import { submitClientForm } from "@/services/catalogue.browser";
import type { LegalStatus, MandateDetailsFormResponse, MandateDetailsSubmission } from "@/types/catalogue.type";
import ClientFields, { clientAnswers, clientDefaults, clientErrorPath, type ClientValues } from "./clientFields";
import { LEGAL_STATUSES, TRANSACTION_MESSAGE_KEY } from "./clientForm.options";
import { Chip, ConsentField, FormFooter, PropertyCard, Section, given, submitErrorMessage } from "./formParts";

interface Values {
    parties: { clientId: string; client: ClientValues }[];
    property: { legalStatus: LegalStatus | ""; titleDeedRef: string };
    otherOwners: string;
    consent: boolean;
}

function toSubmission(v: Values, data: MandateDetailsFormResponse): MandateDetailsSubmission {
    const body: MandateDetailsSubmission = {
        consent: true,
        parties: data.parties.map((p, i) => ({ clientId: p.clientId, client: clientAnswers(p.fields, v.parties[i].client) })),
    };
    const property: MandateDetailsSubmission["property"] = {};
    if (v.property.legalStatus) property.legalStatus = v.property.legalStatus;
    if (given(v.property.titleDeedRef)) property.titleDeedRef = given(v.property.titleDeedRef);
    if (Object.keys(property).length) body.property = property;
    if (given(v.otherOwners)) body.otherOwners = given(v.otherOwners);
    return body;
}

/**
 * MANDATE_DETAILS — before a mandate is signed, the owner fills in what its
 * document prints: every party's identity (the fiche fields of their kind)
 * and what they know of the title. Who the parties are stays the agency's
 * call: other co-owners are named in words, for the advisor to add.
 */
export default function MandateDetailsForm({
    token,
    data,
    onSubmitted,
}: {
    token: string;
    data: MandateDetailsFormResponse;
    onSubmitted: () => void;
}) {
    const t = useTranslations("clientForm");
    const tTx = useTranslations("transactionTypes");
    const several = data.parties.length > 1;

    const methods = useForm<Values>({
        defaultValues: {
            parties: data.parties.map((p) => ({ clientId: p.clientId, client: clientDefaults(p.fields, p.client) })),
            property: { legalStatus: data.property.legalStatus ?? "", titleDeedRef: data.property.titleDeedRef ?? "" },
            otherOwners: "",
            consent: false,
        },
        mode: "onBlur",
    });
    const {
        register,
        control,
        handleSubmit,
        setError,
        clearErrors,
        formState: { errors, isSubmitting },
    } = methods;

    /** `parties.1.client.cin` → that party's field; `property.titleDeedRef`, `otherOwners` as they are. */
    function showServerErrors(details: Record<string, unknown>) {
        for (const key of Object.keys(details)) {
            const m = key.match(/^parties\.(\d+)\.client\.(.+)$/);
            // A party's `clientId` is never typed by the client: only the summary message tells of it.
            if (!m && key.startsWith("parties")) continue;
            const path = m ? clientErrorPath(`parties.${m[1]}.client`, m[2]) : key;
            setError(path as FieldPath<Values>, { type: "server", message: t("errors.checkAnswer") });
        }
    }

    const onSubmit = handleSubmit(async (v) => {
        clearErrors("root");
        try {
            await submitClientForm(token, toSubmission(v, data));
            onSubmitted();
        } catch (error) {
            setError("root", { message: submitErrorMessage(error, t, showServerErrors) });
        }
    });

    return (
        <FormProvider {...methods}>
            <form onSubmit={onSubmit} noValidate>
                <Stack gap={10}>
                    <PropertyCard
                        property={data.property}
                        facts={[
                            { label: t("mandate.ref"), value: data.mandate.ref },
                            { label: t("mandate.transaction"), value: tTx(TRANSACTION_MESSAGE_KEY[data.mandate.transactionType]) },
                        ]}
                    />

                    {data.parties.map((party, i) => (
                        <Stack key={party.clientId} gap={6}>
                            {several && (
                                <Box borderLeft="2px solid" borderColor="secondary.500" pl={4}>
                                    <Text color="white" fontSize="lg" fontWeight="600">
                                        {party.displayName}
                                    </Text>
                                    <Text fontSize="sm" color="whiteAlpha.700">
                                        {[
                                            t(`mandate.roles.${party.role}`),
                                            party.share ? t("mandate.share", { share: Number(party.share) }) : null,
                                        ]
                                            .filter(Boolean)
                                            .join(" · ")}
                                    </Text>
                                </Box>
                            )}
                            <ClientFields
                                prefix={`parties.${i}.client`}
                                fields={party.fields}
                                clientType={party.clientType}
                                // With several parties, the browser cannot know whose details these are.
                                autoComplete={!several}
                            />
                        </Stack>
                    ))}

                    <Section title={t("mandate.sectionTitle")} intro={t("mandate.titleIntro")}>
                        <Field.Root>
                            <Field.Label>{t("mandate.legalStatus")}</Field.Label>
                            <Controller
                                control={control}
                                name="property.legalStatus"
                                render={({ field }) => (
                                    <Wrap gap={2}>
                                        {LEGAL_STATUSES.map((v) => (
                                            <Chip key={v} selected={field.value === v} onClick={() => field.onChange(v)}>
                                                {t(`mandate.legalStatuses.${v}`)}
                                            </Chip>
                                        ))}
                                    </Wrap>
                                )}
                            />
                        </Field.Root>
                        <Field.Root invalid={!!errors.property?.titleDeedRef} maxW={{ md: "320px" }}>
                            <Field.Label>{t("mandate.titleDeedRef")}</Field.Label>
                            <Input
                                placeholder="12345/45"
                                maxLength={80}
                                {...register("property.titleDeedRef", { maxLength: { value: 80, message: t("errors.tooLong", { max: 80 }) } })}
                            />
                            <Field.ErrorText>{errors.property?.titleDeedRef?.message}</Field.ErrorText>
                        </Field.Root>
                    </Section>

                    <Section title={t("mandate.sectionOtherOwners")}>
                        <Field.Root invalid={!!errors.otherOwners}>
                            <Field.Label>{t("mandate.otherOwners")}</Field.Label>
                            <Textarea
                                minH="100px"
                                resize="vertical"
                                placeholder={t("mandate.otherOwnersPlaceholder")}
                                {...register("otherOwners", { maxLength: { value: 2000, message: t("errors.tooLong", { max: 2000 }) } })}
                            />
                            <Field.ErrorText>{errors.otherOwners?.message}</Field.ErrorText>
                        </Field.Root>
                        <ConsentField control={control} name="consent" agency={data.agency.name} />
                    </Section>

                    <FormFooter
                        error={errors.root?.message}
                        submitting={isSubmitting}
                        submitLabel={t("mandate.submit")}
                        note={t("privacyNote", { agency: data.agency.name })}
                    />
                </Stack>
            </form>
        </FormProvider>
    );
}
