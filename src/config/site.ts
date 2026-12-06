export type SiteConfig = typeof siteConfig;

// Canonical origin, no trailing slash. Every absolute URL the site emits —
// canonicals, hreflang alternates, the sitemap, JSON-LD — is built from this,
// so a preview deployment MUST override it or it will advertise production URLs
// and invite Google to index the wrong host.
const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://majestickeys.ma").replace(/\/$/, "");

export const siteConfig = {

  name: "Majestic Keys",
  description: "Premium real estate agency offering luxury properties, expert guidance, and exceptional service for buying, selling, and renting properties.",
  tagline: "Your Key to Luxury Living",
  url: SITE_URL,
  ogImage: `${SITE_URL}/api/og`,


  contact: {
    email: "contact@majestickeys.ma",
    phone: "+212 6 78 90 41 65",
    whatsapp: "+212 6 44 66 56 82",
    address: {
      street: "Angle du boulevard Mohamed Diouri et Rue Salah Eddine Résidence al Mohafada Bureau n°1",
      city: "Kénitra",
      state: "Rabat-Salé-Kénitra",
      zip: "14000",
      country: "Morocco",
    },
  },

  /** Machine-readable hours for the structured data; keep in step with `businessHours`. */
  openingHours: [
    { days: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"], opens: "09:30", closes: "18:30" },
    { days: ["Saturday"], opens: "10:00", closes: "12:30" },
  ],

  /** The places the agency works in, for the structured data and the landing pages. */
  areasServed: ["Kénitra", "Mehdia", "Plage des Nations"],

  businessHours: {
    weekdays: "9:30 AM - 6:30 PM",
    saturday: "10:00 AM - 12:30 PM",
    sunday: "Closed",
    timezone: "GMT+1",
  },


  links: {
    facebook: "https://facebook.com/majestic_keys_immobilier",
    instagram: "https://instagram.com/majestic_keys_immobilier",
    //twitter: "https://twitter.com/majestickeys",
    //linkedin: "https://linkedin.com/company/majestickeys",
    //youtube: "https://youtube.com/@majestickeys",
    //tiktok: "https://tiktok.com/@majestickeys",
    //pinterest: "https://pinterest.com/majestickeys",
  },


  seo: {
    keywords: [
      "real estate",
      "luxury properties",
      "property for sale",
      "homes for rent",
      "real estate agency",
      "Kénitra real estate",
      "luxury homes",
      "property investment",
    ],
    authors: [
      {
        name: "Majestic Keys Team",
        url: `${SITE_URL}/team`,
      },

       {
        name: "Mohammed Zahri",
        url: `${SITE_URL}/team`,
      },
    ],
    creator: "Majestic Keys",
    publisher: "Majestic Keys Real Estate Agency",
    locale: "en_US",
    alternateLocales: ["fr_FR", "ar_MA"], // French and Arabic for Morocco
  },

  // Features & Services
  features: {
    propertyTypes: [
      "Residential",
      "Commercial",
      "Luxury Estates",
      "Apartments",
      "Villas",
      "Land",
      "Investment Properties",
    ],
    services: [
      "Property Sales",
      "Property Rentals",
      "Property Management",
      "Property Valuation",
      "Investment Advisory",
      "Mortgage Assistance",
      "Legal Consultation",
      "Virtual Tours",
    ],
  },

  // Application Settings
  settings: {
    // Pagination
    itemsPerPage: 12,
    propertiesPerPage: 24,
    blogPostsPerPage: 10,

    // Search
    maxSearchResults: 100,
    searchDebounceMs: 300,

    // Images
    maxImageUpload: 10,
    maxImageSize: 5 * 1024 * 1024,
    allowedImageTypes: ["image/jpeg", "image/png", "image/webp"],

    // Property Listing
    minPrice: 50000,
    maxPrice: 50000000,
    currencies: ["MAD", "USD", "EUR"],
    defaultCurrency: "MAD",

    currencyInterrchangeRates: {
      MAD: {
        USD: 0.10,
        EUR: 0.09,
      },
      USD: {
        MAD: 10.0,
        EUR: 0.91,
      },
      EUR: {
        MAD: 11.0,
        USD: 1.10,
      },
    },

    // Maps
    // Kénitra town centre. TODO: replace with the office's exact pin (the
    // "Share > coordinates" of its Google Maps listing) — it feeds the
    // LocalBusiness structured data.
    defaultMapCenter: {
      lat: 34.261,
      lng: -6.5802,
    },
    defaultMapZoom: 12,
  },



  // Analytics & Tracking
  analytics: {
    googleAnalyticsId: process.env.NEXT_PUBLIC_GA_ID,
    facebookPixelId: process.env.NEXT_PUBLIC_FB_PIXEL_ID,
    hotjarId: process.env.NEXT_PUBLIC_HOTJAR_ID,
  },

  // Third-party Integrations
  integrations: {
    mapProvider: "google",
    googleMapsApiKey: process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY,
    mapboxAccessToken: process.env.NEXT_PUBLIC_MAPBOX_TOKEN,
  },


  featureFlags: {
    enableVirtualTours: false,
    enable3DFloorPlans: false,
    enableMortgageCalculator: true,
    enablePropertyComparison: true,
    enableSavedSearches: true,
    enablePriceAlerts: true,
    enableLiveChat: false,
    enableDarkMode: true,
    enableMultiLanguage: true,
    enablePropertyVideos: true,
  },


  api: {
    baseUrl: process.env.NEXT_PUBLIC_API_URL || "/api",
    // The agency's NovaHousing public key, sent as `X-Agency-Key`. Not a secret:
    // it only selects which agency's already-public listings come back, and the
    // browser needs it for the contact form and the page-view beacon. Unset, the
    // property pages fall back to the bundled mock listings.
    agencyKey: process.env.NEXT_PUBLIC_AGENCY_KEY || "",
    timeout: 30000,
    retryAttempts: 3,
    version: "v1",
  },


  cache: {
    propertiesStaleTime: 15 * 60 * 1000, // 15 minutes
    agentsStaleTime: 10 * 60 * 1000, // 10 minutes
    blogsStaleTime: 15 * 60 * 1000, // 15 minutes
    revalidateOnFocus: false,
    revalidateOnReconnect: true,
  },


  emailTemplates: {
    inquiry: {
      subject: "Property Inquiry - Majestic Keys",
      from: "inquiries@majestickeys.ma",
    },
    propertyAlert: {
      subject: "New Property Alert - Majestic Keys",
      from: "alerts@majestickeys.ma",
    },
    newsletter: {
      subject: "Majestic Keys Newsletter",
      from: "newsletter@majestickeys.ma",
    },
  },


  propertyOptions: {
    bedrooms: [1, 2, 3, 4, 5, 6, 7, 8, "9+"],
    bathrooms: [1, 2, 3, 4, 5, "6+"],
    propertyTypes: [
      "House",
      "Apartment",
      "Villa",
      "Penthouse",
      "Studio",
      "Townhouse",
      "Duplex",
      "Land",
      "Commercial",
      "Office",
    ],
    amenities: [
      "Swimming Pool",
      "Gym",
      "Parking",
      "Garden",
      "Balcony",
      "Terrace",
      "Security",
      "Elevator",
      "Air Conditioning",
      "Heating",
      "Fireplace",
      "Storage",
      "Pet Friendly",
      "Furnished",
      "Sea View",
      "City View",
    ],
    listingTypes: ["For Sale", "For Rent", "Sold", "Rented"],
  },



  rateLimits: {
    contactForm: {
      maxRequests: 5,
      windowMs: 60 * 60 * 1000,
    },
    search: {
      maxRequests: 100,
      windowMs: 60 * 1000,
    },
    apiGeneral: {
      maxRequests: 100,
      windowMs: 15 * 60 * 1000,
    },
  },


};

export function getSiteConfig<T extends keyof typeof siteConfig>(
  key: T
): typeof siteConfig[T] {
  return siteConfig[key];
}

export const getContactEmail = () => siteConfig.contact.email;
export const getContactPhone = () => siteConfig.contact.phone;
export const getSocialLinks = () => siteConfig.links;
/** True when listings come from the NovaHousing catalogue rather than the mocks. */
export const isCatalogueEnabled = () => Boolean(siteConfig.api.agencyKey);
export const isFeatureEnabled = (feature: keyof typeof siteConfig.featureFlags) =>
  siteConfig.featureFlags[feature];