import createMiddleware from 'next-intl/middleware';
import {routing} from '@/i18n/routing';

export default createMiddleware({
  ...routing,
  localeDetection: false,
  // No `Link: …; rel="alternate"` header: pages already declare hreflang in
  // their metadata and in sitemap.xml. With the header on, Next stores it in
  // each regenerated ISR entry and the proxy appends another copy on top, so
  // the home page's `link` header grew by ~230 bytes per hourly revalidation
  // until it overflowed nginx's 4 KB proxy_buffer_size and `/` answered 502.
  alternateLinks: false
});

export const config = {
  matcher: ['/((?!_next|.*\\..*|api).*)']
};