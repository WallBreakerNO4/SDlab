"use client";

import { useRef, type KeyboardEvent } from "react";
import { useTranslations } from "next-intl";
import { Check, ChevronDown } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import type { BlindCatalogModel } from "@/lib/blind-test/types";
import { cn } from "@/lib/utils";

type BlindTestModelSelectorProps = {
  models: BlindCatalogModel[];
  selectedRunDir: string | null;
  open: boolean;
  isStarting: boolean;
  onOpenChange: (open: boolean) => void;
  onSelectModel: (runDir: string) => void;
  onStartModel: (runDir: string) => void;
};

export function BlindTestModelSelector({
  models,
  selectedRunDir,
  open,
  isStarting,
  onOpenChange,
  onSelectModel,
  onStartModel,
}: BlindTestModelSelectorProps) {
  const t = useTranslations("blindTest");
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);

  if (models.length === 0) return null;

  const canStartSelected = selectedRunDir !== null && !isStarting;
  const selectedIndex = models.findIndex(
    (model) => model.run_dir === selectedRunDir,
  );

  function handleOptionKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    let nextIndex: number;
    switch (event.key) {
      case "ArrowDown":
      case "ArrowRight":
        nextIndex = (index + 1) % models.length;
        break;
      case "ArrowUp":
      case "ArrowLeft":
        nextIndex = (index - 1 + models.length) % models.length;
        break;
      case "Home":
        nextIndex = 0;
        break;
      case "End":
        nextIndex = models.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    const nextModel = models[nextIndex];
    if (!nextModel) return;
    onSelectModel(nextModel.run_dir);
    optionRefs.current[nextIndex]?.focus();
  }

  return (
    <Collapsible
      open={open}
      onOpenChange={onOpenChange}
      className="w-full"
      data-testid="blind-test-model-picker"
    >
      <CollapsibleTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="min-h-11 w-full justify-between gap-2 px-0 text-left font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground hover:bg-transparent hover:text-foreground aria-expanded:bg-transparent sm:w-auto sm:justify-start"
          data-testid="blind-test-model-picker-toggle"
        >
          <span className="min-w-0 truncate">{t("specificModelToggle")}</span>
          <ChevronDown
            className={cn(
              "size-3.5 shrink-0 transition-transform duration-200 motion-reduce:transition-none",
              open && "rotate-180",
            )}
            aria-hidden="true"
          />
        </Button>
      </CollapsibleTrigger>
      {open ? (
        <CollapsibleContent className="mt-2 border border-border/60 bg-card/60 p-3">
          <div
            data-testid="blind-test-model-picker-panel"
            className="flex flex-col gap-3"
          >
            <div className="text-xs leading-relaxed text-muted-foreground">
              {t("specificModelHint")}
            </div>
            <div
              role="radiogroup"
              aria-label={t("specificModelListAria")}
              className="flex max-h-64 flex-col gap-1.5 overflow-y-auto pr-0.5"
            >
              {models.map((model, index) => {
                const isSelected = model.run_dir === selectedRunDir;
                const isTabStop =
                  selectedIndex === -1 ? index === 0 : index === selectedIndex;
                return (
                  <button
                    key={model.run_dir}
                    ref={(element) => {
                      optionRefs.current[index] = element;
                    }}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    tabIndex={isTabStop ? 0 : -1}
                    data-testid={`blind-test-model-option-${model.run_dir}`}
                    className={cn(
                      "flex min-h-11 w-full items-center justify-between gap-2 border px-3 py-2 text-left text-xs transition-colors focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring/50 focus-visible:outline-none motion-reduce:transition-none",
                      isSelected
                        ? "border-primary bg-primary/10 text-foreground"
                        : "border-border/60 bg-background/40 text-muted-foreground hover:border-border hover:text-foreground",
                    )}
                    onClick={() => onSelectModel(model.run_dir)}
                    onKeyDown={(event) => handleOptionKeyDown(event, index)}
                  >
                    <span className="min-w-0 flex-1 truncate">
                      {model.name || model.run_dir}
                    </span>
                    {isSelected ? (
                      <Check
                        className="size-3.5 shrink-0 text-primary"
                        aria-hidden="true"
                      />
                    ) : null}
                  </button>
                );
              })}
            </div>
            <Button
              type="button"
              size="lg"
              className="min-h-11 w-full px-5 font-mono text-xs uppercase tracking-[0.15em] sm:w-auto sm:self-start"
              data-testid="blind-test-start-model-btn"
              disabled={!canStartSelected}
              onClick={() => {
                if (selectedRunDir) onStartModel(selectedRunDir);
              }}
            >
              {isStarting
                ? t("startingButton")
                : t("startSpecificModelButton")}
            </Button>
          </div>
        </CollapsibleContent>
      ) : null}
    </Collapsible>
  );
}
