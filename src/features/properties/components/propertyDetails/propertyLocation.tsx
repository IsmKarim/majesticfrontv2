import { Box, Text } from "@chakra-ui/react";
import { getTranslations } from "next-intl/server";
import type { Property } from "@/types/property.type";
import ApproximateMap from "./approximateMap";

/** Used when a property has a point but no published radius (the mocks). */
const DEFAULT_RADIUS_METERS = 400;

export default async function PropertyLocation({ property }: { property: Property }) {
  const { latitude, longitude } = property;
  // Not every property has been placed on the map by the agency.
  if (latitude == null || longitude == null) return null;

  const t = await getTranslations("properties.detail");
  const place = [property.neighborhood, property.city].filter(Boolean).join(", ");

  return (
    <Box
      bg="brand.800"
      border="1px solid"
      borderColor="secondary.800"
      borderRadius="sm"
      p={{ base: 6, md: 10 }}
      mt={10}
    >
      <Text
        fontFamily="heading"
        fontSize={{ base: "xl", md: "2xl" }}
        color="secondary.100"
        fontStyle="italic"
        fontWeight="400"
        mb={2}
      >
        {t("location")}
      </Text>
      <Text fontSize="sm" color="secondary.300" mb={6}>
        {place}
      </Text>

      <ApproximateMap
        latitude={latitude}
        longitude={longitude}
        radiusMeters={property.locationRadiusMeters ?? DEFAULT_RADIUS_METERS}
        label={t("locationMapLabel", { place })}
      />

      <Text fontSize="xs" color="secondary.400" mt={4}>
        {t("locationApproximate")}
      </Text>
    </Box>
  );
}
