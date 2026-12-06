"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useRef } from "react";
import { Box } from "@chakra-ui/react";

interface ApproximateMapProps {
  latitude: number;
  longitude: number;
  radiusMeters: number;
  /** Read by screen readers in place of the map. */
  label: string;
}

const GOLD = "#D4AF37";

/**
 * The public point drawn as an area, never a pin: the property is somewhere
 * inside the circle and not at its centre.
 */
export default function ApproximateMap({ latitude, longitude, radiusMeters, label }: ApproximateMapProps) {
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    let map: import("leaflet").Map | undefined;

    // Leaflet touches `window` on import, so it only loads in the browser.
    import("leaflet").then((L) => {
      if (cancelled || !container.current) return;

      const center = L.latLng(latitude, longitude);
      // Wheel zoom off: the map sits mid-page and would swallow the scroll.
      map = L.map(container.current, { scrollWheelZoom: false });

      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 18,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(map);

      // Sized from the centre rather than the circle, which cannot report its
      // bounds before the map has a view. The margin keeps the edge in frame.
      map.fitBounds(center.toBounds(radiusMeters * 3));

      L.circle(center, {
        radius: radiusMeters,
        color: GOLD,
        weight: 2,
        fillColor: GOLD,
        fillOpacity: 0.22,
        interactive: false,
      }).addTo(map);
    });

    return () => {
      cancelled = true;
      map?.remove();
    };
  }, [latitude, longitude, radiusMeters]);

  return (
    <Box
      ref={container}
      role="img"
      aria-label={label}
      h={{ base: "280px", md: "380px" }}
      w="100%"
      bg="brand.700"
      borderRadius="sm"
      overflow="hidden"
      // Keeps Leaflet's high z-indexes from rising above drawers and overlays.
      isolation="isolate"
    />
  );
}
