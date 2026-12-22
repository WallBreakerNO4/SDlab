"use client";

import { useTranslations } from "next-intl";

import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

type BlindTestSessionScopeProps = {
  checked: boolean;
  disabled?: boolean;
  onCheckedChange: (checked: boolean) => void;
};

export function BlindTestSessionScope({
  checked,
  disabled,
  onCheckedChange,
}: BlindTestSessionScopeProps) {
  const t = useTranslations("blindTest");
  const switchId = "blind-test-exclude-nsfw-switch";

  return (
    <div
      data-testid="blind-test-session-scope"
      className="flex flex-col gap-3 border border-border/60 bg-card/60 p-4"
    >
      <div className="flex flex-col gap-1">
        <p className="text-sm font-medium text-foreground">
          {t("sessionScopeTitle")}
        </p>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {t("excludeNsfwDescription")}
        </p>
      </div>
      <div className="flex items-center justify-between gap-3">
        <Label
          htmlFor={switchId}
          className="text-xs leading-relaxed text-foreground"
        >
          {t("excludeNsfwLabel")}
        </Label>
        <Switch
          id={switchId}
          data-testid="blind-test-exclude-nsfw-switch"
          checked={checked}
          disabled={disabled}
          onCheckedChange={onCheckedChange}
        />
      </div>
    </div>
  );
}
