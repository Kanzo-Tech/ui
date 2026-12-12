"use client";

import {
  PreferencesSections,
  SectionBody,
  SectionDescription,
  SectionHeader,
  SectionRoot,
  SectionTitle,
  SectionTitleGroup,
  ShellMain,
} from "@kanzo-tech/ui";
import { ScreenHeader } from "./header";

/**
 * Settings, a page of keasy's own, reached from the user menu: the same `PreferencesSections` the
 * drawer renders, inline, under the product's own header.
 *
 * One claim, and the whole section mechanism rests on it: **a section is independent of the
 * surface that hosts it.** The page and the drawer both render `PreferencesSections` — the theme,
 * density, and whatever the packages a host installed contribute — and nothing here is a
 * settings-page variant of anything. If it ever needs to be, the mechanism has failed.
 *
 * The page keeps a reading width, left-aligned under the header, and the theme picker lays its
 * cards out on an auto-fill grid inside whatever it is given. `/docs/layout/preferences` opens the
 * showcase here, at `#/settings`.
 */
export function Settings() {
  return (
    <>
      <ScreenHeader crumbs={[{ label: "Settings" }]} />
      <ShellMain className="overflow-y-auto bg-background">
        <SectionRoot className="w-full max-w-4xl" fill={false}>
          <SectionHeader scale="page">
            <SectionTitleGroup>
              <SectionTitle level={1} scale="page">
                Settings
              </SectionTitle>
              <SectionDescription>
                Choose how keasy looks to you. Selections apply immediately and are saved to this
                browser — every control here is the same component the floating panel renders.
              </SectionDescription>
            </SectionTitleGroup>
          </SectionHeader>
          <SectionBody scale="page">
            <PreferencesSections />
          </SectionBody>
        </SectionRoot>
      </ShellMain>
    </>
  );
}
