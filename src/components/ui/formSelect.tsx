"use client";

import { useMemo } from "react";
import { Portal, Select, createListCollection } from "@chakra-ui/react";

type Option = { label: string; value: string };

/**
 * A controlled select for forms, dressed like the search bar's GlassSelect:
 * a dark glass dropdown, serif options, the chosen one in gold.
 *
 * Built on Chakra's Select rather than a native <select>: the browser draws a
 * native option list in its own light theme, which left the site's white text
 * unreadable on a white list. This one also keeps keyboard navigation and
 * screen-reader semantics. "" means nothing chosen.
 */
export default function FormSelect({
    options,
    value,
    onChange,
    onBlur,
    placeholder,
    name,
    invalid,
    maxW,
}: {
    options: Option[];
    value: string;
    onChange: (value: string) => void;
    onBlur?: () => void;
    placeholder?: string;
    name?: string;
    invalid?: boolean;
    maxW?: Record<string, string> | string;
}) {
    const collection = useMemo(() => createListCollection({ items: options }), [options]);

    return (
        <Select.Root
            collection={collection}
            value={value ? [value] : []}
            onValueChange={(e) => onChange(e.value[0] ?? "")}
            onInteractOutside={onBlur}
            name={name}
            invalid={invalid}
            positioning={{ sameWidth: true }}
            w="full"
            maxW={maxW}
        >
            <Select.HiddenSelect />
            <Select.Control>
                <Select.Trigger
                    cursor="pointer"
                    borderColor={invalid ? "red.400" : "whiteAlpha.300"}
                    _hover={{ borderColor: "secondary.500" }}
                    _focusVisible={{ borderColor: "secondary.500", outline: "none" }}
                    _open={{ borderColor: "secondary.500" }}
                >
                    <Select.ValueText placeholder={placeholder} color="white" _placeholder={{ color: "whiteAlpha.500" }} />
                </Select.Trigger>
                <Select.IndicatorGroup>
                    <Select.Indicator color="whiteAlpha.600" />
                </Select.IndicatorGroup>
            </Select.Control>
            <Portal>
                <Select.Positioner>
                    <Select.Content
                        maxH="300px"
                        overflowY="auto"
                        borderRadius="xl"
                        bg="rgba(5, 11, 18, 0.92)"
                        backdropFilter="blur(20px) saturate(160%)"
                        border="1px solid rgba(255, 255, 255, 0.15)"
                        boxShadow="0 8px 32px rgba(0, 0, 0, 0.4)"
                        py={2}
                    >
                        {collection.items.map((item) => (
                            <Select.Item
                                item={item}
                                key={item.value}
                                px={4}
                                py={2.5}
                                cursor="pointer"
                                fontFamily="serif"
                                fontSize="md"
                                color="whiteAlpha.800"
                                _highlighted={{ bg: "rgba(255, 255, 255, 0.12)", color: "white" }}
                                _checked={{ color: "secondary.400" }}
                            >
                                {item.label}
                                <Select.ItemIndicator color="secondary.400" />
                            </Select.Item>
                        ))}
                    </Select.Content>
                </Select.Positioner>
            </Portal>
        </Select.Root>
    );
}
