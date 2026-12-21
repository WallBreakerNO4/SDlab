import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { hasLocale } from "next-intl";

import { routing } from "@/i18n/routing";
import { buildSeoMetadata } from "@/lib/metadata-utils";
import { BlindTestClient } from "@/components/blind-test/blind-test-client";

interface BlindTestPageProps {
  params: Promise<{ locale: string }>;
}

export async function generateMetadata({
  params,
}: BlindTestPageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "blindTest" });

  return buildSeoMetadata({
    locale,
    path: "/blind-test",
    title: t("metaTitle"),
    description: t("metaDescription"),
  });
}

export default async function BlindTestPage({ params }: BlindTestPageProps) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  return <BlindTestClient />;
}
