import { ImageResponse } from "next/og";

import { siteConfig } from "@/config/site";

/**
 * The image shown when a page of the site is shared (Open Graph / Twitter):
 * the agency's name on its own colours, 1200x630. Drawn here rather than kept
 * as a file so it can never drift from the brand name or the places served.
 *
 * Under `/api` so the locale proxy leaves it alone.
 */
export async function GET() {
    return new ImageResponse(
        (
            <div
                style={{
                    width: "100%",
                    height: "100%",
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    background: "linear-gradient(135deg, #050B12 0%, #0D1B2A 60%, #14273B 100%)",
                    color: "#FFFFFF",
                    padding: 80,
                }}
            >
                <div style={{ width: 120, height: 2, background: "#D4AF37", marginBottom: 40 }} />
                <div style={{ fontSize: 96, fontWeight: 700, letterSpacing: 6, textTransform: "uppercase" }}>
                    {siteConfig.name}
                </div>
                <div style={{ fontSize: 34, color: "#D4AF37", marginTop: 24, letterSpacing: 8, textTransform: "uppercase" }}>
                    Immobilier
                </div>
                <div style={{ fontSize: 30, color: "#C9D1DA", marginTop: 48 }}>
                    {siteConfig.areasServed.join("  ·  ")}
                </div>
                <div style={{ width: 120, height: 2, background: "#D4AF37", marginTop: 40 }} />
            </div>
        ),
        { width: 1200, height: 630 },
    );
}
