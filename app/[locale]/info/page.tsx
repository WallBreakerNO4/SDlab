import type { Metadata } from "next";
import ReactMarkdown from "react-markdown";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { hasLocale } from "next-intl";
import { notFound } from "next/navigation";

import { routing } from "@/i18n/routing";
import { buildSeoMetadata } from "@/lib/metadata-utils";
import infoZh from "@/data/info-page.md";
import infoEn from "@/data/info-page.en.md";

export const dynamic = "force-static";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "metadata.info" });
  const title = t("title");
  const description = t("description");
  return buildSeoMetadata({ locale, path: "/info", title, description });
}

export default async function InfoPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const content = locale === "en" ? infoEn : infoZh;

  return (
    <main className="h-full w-full overflow-y-auto overflow-x-hidden">
      <div className="container mx-auto pt-8 md:pt-16 pb-[calc(2.5rem+env(safe-area-inset-bottom))] md:pb-[calc(4rem+env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))]">
        <div className="prose-custom mx-auto max-w-3xl min-w-0">
          <ReactMarkdown>{content}</ReactMarkdown>
        </div>
      </div>
    </main>
  );
}
