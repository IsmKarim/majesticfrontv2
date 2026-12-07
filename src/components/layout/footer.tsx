"use client"
import { navigationConfig } from "@/config/navigation";
import { siteConfig } from "@/config/site";
import {
    Box,
    Button,
    Container,
    Flex,
    Text,
    SimpleGrid,
    Stack,
    Link,
    Icon,
} from "@chakra-ui/react";
import { useTranslations } from "next-intl";
import NextLink from "next/link";
import Logo from "../ui/logo";
import { buildWhatsAppHref } from "@/features/properties/whatsapp";
import { cityName } from "@/config/propertyOptions";
import { LANDING_PAGES } from "@/features/landing/landing.config";
// Assuming you have react-icons installed. If not, use generic Chakra Icons or text.
import { FaPhoneAlt, FaEnvelope, FaCalendarCheck, FaFacebook, FaInstagram, FaWhatsapp } from "react-icons/fa";
import { MdLocationOn } from "react-icons/md";

const { street, city, state, zip, country } = siteConfig.contact.address;
const fullAddress = `${street}, ${city}`;

const SOCIAL_LINKS = [
    { icon: FaFacebook, href: siteConfig.links.facebook, label: "Facebook" },
    { icon: FaInstagram, href: siteConfig.links.instagram, label: "Instagram" },
   // { icon: FaLinkedin, href: siteConfig.links.linkedin, label: "LinkedIn" },
];

export function FooterView({ year }: { year: number }) {
    const t = useTranslations("footer");
    const tNav = useTranslations("nav");
    const tLanding = useTranslations("landing");
    // defined colors for easy tweaking
    const bgBrand = "brand.900"; // slightly darker than 500 for footer
    const textMuted = "gray.400";
    const accent = "secondary.500";

    return (
        <Box bg={bgBrand} color="white" position="relative" >
            <Container maxW="container.xl" pt={10}>
                <Box
                    id="footer-cta"
                    bg="rgba(10, 12, 16, 0.72)"
                    bgGradient="linear(to-br, rgba(255,255,255,0.10), rgba(255,255,255,0.02))"
                    backdropFilter="blur(18px) saturate(160%)"
                    border="1px solid"
                    borderColor="whiteAlpha.200"
                    boxShadow="0 22px 70px rgba(0,0,0,0.55)"
                    position="relative"
                    overflow="hidden"
                    p={{ base: 6, md: 10 }}
                    top="-6rem"
                    borderTop="4px solid"
                    borderTopColor={accent}
                    _before={{
                        content: `""`,
                        position: "absolute",
                        inset: 0,
                        pointerEvents: "none",
                        bgGradient:
                            "radial-gradient(circle at 20% 0%, rgba(255,255,255,0.22) 0%, rgba(255,255,255,0.06) 35%, rgba(255,255,255,0) 60%)",
                    }}
                >
                    <Flex direction={{ base: "column", lg: "row" }} align={{ base: "stretch", lg: "center" }} justify="space-between" gap={6}>
                        <Box>
                            <Text fontSize="2xl" fontWeight="bold" mb={2}>
                                {t("ctaTitle")}
                            </Text>
                            <Text color="whiteAlpha.800">
                                {t("ctaBody")}
                            </Text>
                        </Box>

                        <Flex gap={3} direction={{ base: "column", sm: "row" }} wrap="wrap" w={{ base: "100%", lg: "auto" }} flexShrink={0}>
                            <Button
                                asChild
                                size="lg"
                                flex={{ sm: "1 1 auto" }}
                                bg={accent}
                                _hover={{ bg: "secondary.400", transform: "translateY(-6px)" }}
                                transition="all 0.2s"
                            >
                                <Link
                                    href={buildWhatsAppHref(siteConfig.contact.whatsapp, t("whatsAppMessage"))}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                >
                                    <FaWhatsapp />  {t("message")}
                                </Link>
                            </Button>
                            <Button
                                asChild
                                size="lg"
                                flex={{ sm: "1 1 auto" }}
                                variant="outline"
                                color="white"
                                borderColor="whiteAlpha.400"
                                _hover={{ bg: "whiteAlpha.100", transform: "translateY(-6px)" }}
                            >
                                <Link href={`tel:${siteConfig.contact.phone.replace(/[^\d+]/g, "")}`}>
                                    <FaPhoneAlt />  {t("call")}
                                </Link>
                            </Button>
                            <Button
                                asChild
                                size="lg"
                                flex={{ sm: "1 1 auto" }}
                                bg="white"
                                color="brand.900"
                                _hover={{ bg: "gray.100", transform: "translateY(-6px)" }}
                            >
                                {/* The public "prise de rendez-vous". */}
                                <NextLink href="/rdv">
                                    <FaCalendarCheck />{t("visit")}
                                </NextLink>
                            </Button>
                        </Flex>
                    </Flex>
                </Box>
            </Container>

            {/* 2. MAIN FOOTER CONTENT */}
            <Container maxW="container.xl" pb={10} px={{ base: 6, md: 10 }}>
                <SimpleGrid columns={{ base: 1, sm: 2, md: 4 }} gap={10}>

                    {/* Column 1: Brand & Tagline */}
                    <Stack gap={6}>
                        <Box>
                            <Logo />
                        </Box>
                        <Text color={textMuted} fontSize="sm">
                            {t("tagline")}
                        </Text>
                        <Flex gap={4}>
                            {/* Social Icons with hover effects */}
                            {SOCIAL_LINKS.map(({ icon, href, label }) => (
                                <Link
                                    key={label}
                                    href={href}
                                    aria-label={label}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    bg="whiteAlpha.100"
                                    p={2}
                                    rounded="full"
                                    _hover={{ bg: accent, color: "white" }}
                                    transition="all 0.3s"
                                >
                                    <Icon as={icon} boxSize={5} />
                                </Link>
                            ))}
                        </Flex>
                    </Stack>

                    {/* Column 2: Navigation */}
                    <Stack align={"flex-start"}>
                        <Text fontWeight={"bold"} fontSize={"lg"} mb={2} color={accent}>
                            {t("navigation")}
                        </Text>
                        {navigationConfig.mainNav.map((navItem, index) => (
                            <Link
                                key={index}
                                href={navItem.href || "#"}
                                color={textMuted}
                                _hover={{ color: "white", paddingLeft: "5px" }}
                                transition="all 0.2s"
                            >
                                {tNav(navItem.title)}
                            </Link>
                        ))}
                    </Stack>

                    {/* Column 3: Legal / Extra (Replacing the duplicate nav map) */}
                    <Stack align={"flex-start"}>
                        <Text fontWeight={"bold"} fontSize={"lg"} mb={2} color={accent}>
                            {t("support")}
                        </Text>
                        <Link href="#" color={textMuted} _hover={{ color: "white" }}>{t("faq")}</Link>
                        <Link href="#" color={textMuted} _hover={{ color: "white" }}>{t("privacy")}</Link>
                        <Link href="#" color={textMuted} _hover={{ color: "white" }}>{t("terms")}</Link>
                        <Link href="#" color={textMuted} _hover={{ color: "white" }}>{t("careers")}</Link>
                    </Stack>

                    {/* Column 4: Contact Info (Replacing the duplicate nav map) */}
                    <Stack align={"flex-start"}>
                        <Text fontWeight={"bold"} fontSize={"lg"} mb={2} color={accent}>
                            {t("details")}
                        </Text>

                        <Flex align="center" gap={3} color={textMuted}>
                            <Icon as={MdLocationOn} color={accent} />
                            <Text fontSize="sm">{fullAddress}</Text>
                        </Flex>

                        <Flex align="center" gap={3} color={textMuted}>
                            <Icon as={FaPhoneAlt} color={accent} boxSize={3} />
                            <Link href={`tel:${siteConfig.contact.phone.replace(/[^\d+]/g, "")}`} fontSize="sm" color={textMuted} _hover={{ color: "white" }}>
                                {siteConfig.contact.phone}
                            </Link>
                        </Flex>

                        <Flex align="center" gap={3} color={textMuted}>
                            <Icon as={FaEnvelope} color={accent} boxSize={3} />
                            <Link href={`mailto:${siteConfig.contact.email}`} fontSize="sm" color={textMuted} _hover={{ color: "white" }}>
                                {siteConfig.contact.email}
                            </Link>
                        </Flex>
                    </Stack>

                </SimpleGrid>

                {/* The area pages: one link each, so visitors and crawlers reach them from every page. */}
                <Flex
                    as="nav"
                    aria-label={t("areas")}
                    wrap="wrap"
                    align="baseline"
                    gap={{ base: 3, md: 5 }}
                    mt={10}
                    pt={6}
                    borderTop="1px solid"
                    borderColor="whiteAlpha.200"
                >
                    <Text fontWeight="bold" fontSize="sm" color={accent}>
                        {t("areas")}
                    </Text>
                    {LANDING_PAGES.map(({ path, intent, city }) => (
                        <Link key={path} asChild fontSize="sm" color={textMuted} _hover={{ color: "white" }}>
                            <NextLink href={path}>{tLanding("link", { intent, city: cityName(city) })}</NextLink>
                        </Link>
                    ))}
                </Flex>
            </Container>


            <Box py={6} bg="blackAlpha.300">
                <Container maxW="container.xl">
                    <Flex
                        direction={{ base: 'column', md: 'row' }}
                        justify={{ base: 'center', md: 'space-between' }}
                        align={{ base: 'center', md: 'center' }}
                    >
                        <Text fontSize="sm" color={textMuted}>
                            © {year} {siteConfig.name}. {t("rights")}
                        </Text>
                        <Stack direction={'row'} gap={6} mt={{ base: 4, md: 0 }}>
                            <Link fontSize={'sm'} color={textMuted} _hover={{ color: accent }}>{t("privacyShort")}</Link>
                            <Link fontSize={'sm'} color={textMuted} _hover={{ color: accent }}>{t("termsShort")}</Link>
                        </Stack>
                    </Flex>
                </Container>
            </Box>
        </Box>
    )
}