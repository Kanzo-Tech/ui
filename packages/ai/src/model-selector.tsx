"use client";

import { ChevronDownIcon, CloudIcon, LockIcon } from "lucide-react";
import type React from "react";
import { Badge, Button, Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "@kanzo-tech/ui";

/** One model a person may pick: its name, one line on what it is good for, and where a question to it goes. */
export interface ModelOption {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  /** `true` when it runs in this browser and nothing leaves it; `false` when the question is sent elsewhere. */
  readonly private: boolean;
  /** Offered but not pickable yet — a workspace model nobody has set up. Its `description` says why. */
  readonly disabled?: boolean;
}

/** Every word `ModelSelector` draws. English by default. */
export interface ModelSelectorTranslations {
  /** The trigger's accessible name. */
  label: string;
  private: string;
  leaves: string;
}

const ENGLISH: ModelSelectorTranslations = { label: "Choose a model", private: "Private", leaves: "Leaves browser" };

export interface ModelSelectorProps {
  models: readonly ModelOption[];
  /** The picked model's `id`. */
  value: string;
  onValueChange: (id: string) => void;
  translations?: Partial<ModelSelectorTranslations>;
}

/**
 * **The model picker under a composer** — AI Elements' `ModelSelector`, and the one Claude and T3
 * Chat draw: each model by its name, one line on what it is for, and a badge for where the question
 * goes, *Private* or *Leaves browser* (#210: whether the data leaves the browser is said on the
 * choice itself, not behind it). Picking a bigger model is the deeper thinking, so a host offers no
 * second switch for reasoning. Over `Menu`'s radio group, so it is a menu to assistive technology and
 * keyboard alike. The trigger names the picked model, with a lock or a cloud for the same fact.
 *
 * *What would reverse it:* a host offering models by provider with search — AI Elements' own is a
 * `Command` palette for that — when a menu of a few stops being enough.
 */
export function ModelSelector({ models, value, onValueChange, translations }: ModelSelectorProps) {
  const t = { ...ENGLISH, ...translations };
  const picked = models.find((model) => model.id === value) ?? models[0];
  return (
    <Menu positioning={{ placement: "top-start" }}>
      <MenuTrigger asChild>
        {/* Its name truncates in a narrow composer and goes under 12rem of `PromptInputTools`, the
            icon saying where a question goes and the label which model it is. */}
        <Button aria-label={t.label} className="min-w-0" size="sm" variant="ghost">
          {picked?.private === false ? <CloudIcon aria-hidden /> : <LockIcon aria-hidden />}
          <span className="truncate @max-[12rem]/tools:hidden">{picked?.name}</span>
          <ChevronDownIcon aria-hidden className="text-muted-foreground" />
        </Button>
      </MenuTrigger>
      <MenuContent className="w-80">
        <MenuRadioGroup onValueChange={(details) => onValueChange(details.value)} value={picked?.id ?? ""}>
          {models.map((model) => (
            <MenuRadioItem disabled={model.disabled} key={model.id} value={model.id}>
              <Choice model={model} t={t} />
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
}

function Choice({ model, t }: { model: ModelOption; t: ModelSelectorTranslations }): React.ReactNode {
  return (
    <span className="flex min-w-0 flex-col gap-1 py-1">
      <span className="flex items-center gap-2">
        <span className="truncate font-medium">{model.name}</span>
        <Badge pill variant={model.private ? "success" : "warning"}>
          {model.private ? t.private : t.leaves}
        </Badge>
      </span>
      <span className="text-muted-foreground text-xs">{model.description}</span>
    </span>
  );
}
