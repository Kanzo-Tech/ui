import { notFound } from "next/navigation";
import { KeasyShowcase } from "@/showcases/keasy/default";

/**
 * Standalone, chrome-free route for a showcase, one per name.
 *
 * Showcases are whole arrangements: they claim the viewport, own their own scrolling and are judged at full
 * width. Rendering one inside the docs layout would put it in a content column and prove
 * nothing, so it gets its own page and the docs embed that page in an iframe.
 */
const SHOWCASES = {
  // The one showcase: one product's screens — the dashboard behind a rail, Discover full screen,
  // and Settings, which `/docs/layout/preferences` opens on. Its route is the hash, so
  // `#/graphs/archive/discover` opens on a screen.
  keasy: KeasyShowcase,
  // No theme-studio and no theme-gallery here any more. Both left `showcases/` entirely: the
  // studio is the route `/theme-generator` and the gallery is the page `/docs/themes`. Neither was
  // an arrangement the documentation exhibits — one is an instrument it offers and the other is a
  // catalogue — and an iframe was costing them a URL, a title and their place in the nav.
} as const;

type ShowcaseName = keyof typeof SHOWCASES;

export function generateStaticParams() {
  return Object.keys(SHOWCASES).map((name) => ({ name }));
}

export default async function Page(props: { params: Promise<{ name: string }> }) {
  const { name } = await props.params;
  const Showcase = SHOWCASES[name as ShowcaseName];
  if (!Showcase) notFound();
  return <Showcase />;
}

export async function generateMetadata(props: { params: Promise<{ name: string }> }) {
  const { name } = await props.params;
  return { title: `${name} showcase` };
}
