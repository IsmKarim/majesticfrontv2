// src/app/[locale]/layout.tsx
import type { Metadata, Viewport } from 'next';
import { ReactNode } from 'react';

import { GoogleAnalytics } from '@next/third-parties/google';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages, getTranslations, setRequestLocale } from 'next-intl/server';

import { locales, defaultLocale, HTML_LANG, type Locale } from '@/i18n/locales';
import { ogLocales } from '@/config/seo';
import { siteConfig } from '@/config/site';
import { cormorant_garamond, display, noto_serif_sc } from '@/theme/fonts';
import './globals.css';
import { Provider } from '@/components/ui/provider';
import { Box } from '@chakra-ui/react';
import { Footer, Navbar } from '@/components/layout';
import JsonLd from '@/components/seo/jsonLd';
import SiteViewBeacon from '@/components/layout/components/siteViewBeacon';

export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: rawLocale } = await params;
  const locale = (locales.includes(rawLocale as Locale) ? rawLocale : defaultLocale) as Locale;
  const t = await getTranslations({ locale, namespace: 'seo' });
  const content = {
    title: t('title'),
    description: t('description'),
    // `keywords` is an array in the catalog, so it has to be read raw.
    keywords: t.raw('keywords') as string[],
    ogLocale: ogLocales[locale],
  };
  const localePath = locale === defaultLocale ? '' : `/${locale}`;

  return {
    metadataBase: new URL(siteConfig.url),
    title: {
      default: content.title,
      template: `%s | ${siteConfig.name}`,
    },
    description: content.description,
    keywords: content.keywords,
    authors: siteConfig.seo.authors,
    creator: siteConfig.seo.creator,
    publisher: siteConfig.seo.publisher,
    alternates: {
      canonical: localePath || '/',
      languages: {
        ...Object.fromEntries(locales.map((l) => [l, l === defaultLocale ? '/' : `/${l}`])),
        'x-default': '/',
      },
    },
    openGraph: {
      type: 'website',
      url: localePath || '/',
      siteName: siteConfig.name,
      title: content.title,
      description: content.description,
      locale: content.ogLocale,
      alternateLocale: locales.filter((l) => l !== locale).map((l) => ogLocales[l]),
      images: [
        {
          url: '/api/og',
          width: 1200,
          height: 630,
          alt: `${siteConfig.name} — ${content.title}`,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: content.title,
      description: content.description,
      images: ['/api/og'],
    },
    robots: {
      index: true,
      follow: true,
      googleBot: {
        index: true,
        follow: true,
        'max-image-preview': 'large',
        'max-snippet': -1,
        'max-video-preview': -1,
      },
    },
  };
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#0D1B2A',
};

function RealEstateAgentJsonLd() {
  const { street, city, state, zip, country } = siteConfig.contact.address;

  const schema = {
    '@context': 'https://schema.org',
    '@type': 'RealEstateAgent',
    '@id': `${siteConfig.url}/#agency`,
    name: siteConfig.name,
    description: siteConfig.description,
    url: siteConfig.url,
    logo: `${siteConfig.url}/logo.png`,
    image: `${siteConfig.url}/api/og`,
    telephone: siteConfig.contact.phone,
    email: siteConfig.contact.email,
    priceRange: '$$$',
    address: {
      '@type': 'PostalAddress',
      streetAddress: street,
      addressLocality: city,
      addressRegion: state,
      postalCode: zip,
      addressCountry: country === 'Morocco' ? 'MA' : country,
    },
    geo: {
      '@type': 'GeoCoordinates',
      latitude: siteConfig.settings.defaultMapCenter.lat,
      longitude: siteConfig.settings.defaultMapCenter.lng,
    },
    openingHoursSpecification: siteConfig.openingHours.map(({ days, opens, closes }) => ({
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: days,
      opens,
      closes,
    })),
    // Where the agency works — what a "real estate agency in Mehdia" search matches.
    areaServed: siteConfig.areasServed.map((name) => ({ '@type': 'City', name })),
    sameAs: Object.values(siteConfig.links),
  };

  return <JsonLd data={schema} />;
}

export default async function RootLayout({
  children,
  params
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const messages = await getMessages();
  return (
    <html
      lang={HTML_LANG[locale as Locale] ?? locale}
      suppressHydrationWarning
      className={`${cormorant_garamond.variable} ${noto_serif_sc.variable}`}
    >
      <body className={cormorant_garamond.variable}>
        <RealEstateAgentJsonLd />
        <NextIntlClientProvider locale={locale} messages={messages}>
          <Provider>
            <SiteViewBeacon />
            <Navbar />
            <Box minH="calc(100vh)" bg="brand.500" pb={{ base: 20, md: 28 }}>
              {children}
            </Box>
            <Footer />
          </Provider>
        </NextIntlClientProvider>
      </body>
      {/* GA4 via gtag.js, loaded after hydration. Rendered only when NEXT_PUBLIC_GA_ID is set at build time. */}
      {siteConfig.analytics.googleAnalyticsId && (
        <GoogleAnalytics gaId={siteConfig.analytics.googleAnalyticsId} />
      )}
    </html>
  );
}
