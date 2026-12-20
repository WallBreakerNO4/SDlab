"use client";

import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { Link } from "@/i18n/navigation";

export default function NotFoundPage() {
  const tMeta = useTranslations("metadata.notFound");

  return (
    <main className="flex h-full w-full overflow-y-auto overflow-x-hidden py-6 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
      <Empty className="m-auto w-full max-w-lg shrink-0">
        <EmptyHeader>
          <EmptyTitle className="wrap-break-word">{tMeta("title")}</EmptyTitle>
          <EmptyDescription className="wrap-break-word">
            {tMeta("description")}
          </EmptyDescription>
        </EmptyHeader>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
          <Button type="button" asChild className="min-h-11 min-w-28 px-5">
            <Link href="/">{tMeta("goHome")}</Link>
          </Button>
        </div>
      </Empty>
    </main>
  );
}
