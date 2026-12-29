"use client";

import { ChevronDownIcon, CloudIcon, HardDriveIcon } from "lucide-react";
import { Badge, Button, Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "@kanzo-tech/ui";

/** One model a connection serves. `id` is unique across every connection the selector holds. */
export interface ModelOption {
  readonly id: string;
  readonly name: string;
  /** Offered but not pickable — a model nobody has set up. `description` says why. */
  readonly disabled?: boolean;
  readonly description?: string;
}

/**
 * One endpoint the host's server reaches, and the models it serves. Where a question to it goes is
 * the host's to say, and only what it verified: `local` when the endpoint is on the host's own
 * network (keasy's server resolves the name and finds a loopback or private address); otherwise
 * `to`, who receives it — the provider, or the host's name when there is no provider to name.
 */
export interface ModelConnection {
  readonly id: string;
  /** *Ollama*, *Anthropic*. */
  readonly name: string;
  readonly local: boolean;
  /** Who receives a question when it is not local: *Anthropic*, *llm.example.org*. */
  readonly to: string;
  readonly models: readonly ModelOption[];
}

/** Every word `ModelSelector` draws. English by default. */
export interface ModelSelectorTranslations {
  /** The trigger's accessible name. */
  label: string;
  local: string;
  /** The trigger's badge for a model whose questions leave the browser for somewhere not local. */
  leaves: string;
  /** A connection whose questions leave, by who receives them. */
  sent: (to: string) => string;
}

const ENGLISH: ModelSelectorTranslations = {
  label: "Choose a model",
  local: "Local",
  leaves: "Leaves the browser",
  sent: (to) => `Sent to ${to}`,
};

export interface ModelSelectorProps {
  connections: readonly ModelConnection[];
  /** The picked model's `id`. */
  value: string;
  onValueChange: (id: string) => void;
  translations?: Partial<ModelSelectorTranslations>;
}

/**
 * **The model picker under a composer** — Zed's agent panel picker, models grouped under the
 * provider that serves them, each group saying where a question goes: *Local*, or *Sent to
 * Anthropic*. Whether the data leaves is said on the choice itself, not behind it (#210), and the
 * trigger keeps it as a badge, *Local* or *Leaves the browser*, and an icon — a drive for local, a
 * cloud for the rest — that still says it where the badge's words do not fit. It never says local on a
 * guess: the connection carries what the host verified, and an endpoint it could not place is named
 * by its host, as one that leaves. Open WebUI has its admin declare each connection *Local* or
 * *External*; declared, it can be wrong, so here it is the host's finding.
 *
 * One `MenuRadioGroup` per connection, each labelled by its heading, so a screen reader hears the
 * destination with the group; picking in any group picks the one value. Over `Menu`, so it is a menu
 * to assistive technology and keyboard alike.
 *
 * *What would reverse it:* enough models that a menu stops being enough — AI Elements' own selector
 * is a `Command` palette with search, for that.
 */
export function ModelSelector({ connections, value, onValueChange, translations }: ModelSelectorProps) {
  const t = { ...ENGLISH, ...translations };
  const owner = connections.find((c) => c.models.some((m) => m.id === value)) ?? connections[0];
  const picked = owner?.models.find((m) => m.id === value) ?? owner?.models[0];
  return (
    <Menu positioning={{ placement: "top-end" }}>
      <MenuTrigger asChild>
        {/* One line at any width, giving way in order: the name truncates, then goes under 16rem
            of `PromptInputTools`; the badge saying where a question goes stays, its words going
            only under 9rem, where the drive or the cloud still says it. */}
        <Button aria-label={t.label} className="min-w-0" size="sm" title={owner && where(owner, t)} variant="ghost">
          {owner?.local ? <HardDriveIcon aria-hidden /> : <CloudIcon aria-hidden />}
          <span className="truncate @max-[16rem]/tools:hidden">{picked?.name}</span>
          {owner && (
            <Badge className="shrink-0 @max-[9rem]/tools:sr-only" size="sm" variant={owner.local ? "secondary" : "outline"}>
              {owner.local ? t.local : t.leaves}
            </Badge>
          )}
          <ChevronDownIcon aria-hidden className="text-muted-foreground" />
        </Button>
      </MenuTrigger>
      <MenuContent className="w-72">
        {connections.map((connection) => (
          <MenuRadioGroup
            heading={`${connection.name} · ${where(connection, t)}`}
            key={connection.id}
            onValueChange={(details) => onValueChange(details.value)}
            value={picked?.id ?? ""}
          >
            {connection.models.map((model) => (
              <MenuRadioItem disabled={model.disabled} key={model.id} value={model.id}>
                <span className="flex min-w-0 flex-col py-0.5">
                  <span className="truncate">{model.name}</span>
                  {model.description && <span className="text-muted-foreground text-xs">{model.description}</span>}
                </span>
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        ))}
      </MenuContent>
    </Menu>
  );
}

const where = (connection: ModelConnection, t: ModelSelectorTranslations) => (connection.local ? t.local : t.sent(connection.to));
