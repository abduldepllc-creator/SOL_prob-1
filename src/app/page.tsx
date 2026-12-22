import {
  ArrowRight,
  CalendarClock,
  Gauge,
  LineChart,
  ReceiptText,
  SearchCheck,
  ShieldCheck,
  WalletCards,
} from "lucide-react";
import Link from "next/link";

import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { siteConfig } from "@/config/site";

const pillars = [
  {
    verb: "Understand it",
    icon: Gauge,
    text: "Log meter readings between bills and see exactly how many units you use each day, week and month.",
  },
  {
    verb: "Predict it",
    icon: CalendarClock,
    text: "Know your expected units and a realistic bill range before the official bill arrives — with every assumption shown.",
  },
  {
    verb: "Control it",
    icon: WalletCards,
    text: "Set a monthly budget and get a daily unit allowance that keeps your household on track.",
  },
];

const features = [
  { icon: LineChart, title: "Personal electricity timeline", text: "Your own history of readings and consumption, kept independently of any provider." },
  { icon: ReceiptText, title: "Bill history you control", text: "Upload or enter bills and keep every figure reviewable and correctable." },
  { icon: SearchCheck, title: "Bill change investigator", text: "See what changed between bills — units, billing days, adjustments and taxes." },
  { icon: ShieldCheck, title: "Private by design", text: "Consumer reference numbers are encrypted and only ever shown masked." },
];

export default function HomePage() {
  return (
    <div className="min-h-dvh bg-background">
      <header className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5 sm:px-8">
        <Logo />
        <Button asChild variant="ghost">
          <Link href="/login">Sign in</Link>
        </Button>
      </header>

      <main>
        <section className="mx-auto max-w-6xl px-5 pt-14 pb-20 sm:px-8 sm:pt-20">
          <div className="max-w-3xl space-y-6">
            <p className="inline-flex items-center gap-2 rounded-full border bg-card px-3 py-1 text-xs font-semibold text-secondary-foreground shadow-card">
              <span className="size-1.5 rounded-full bg-spark" aria-hidden="true" />
              Electricity intelligence for Pakistani households
            </p>
            <h1 className="text-4xl leading-[1.1] font-extrabold text-balance sm:text-6xl">
              {siteConfig.tagline.split(". ").map((part, i, all) => (
                <span key={part} className={i === all.length - 1 ? "text-primary" : undefined}>
                  {part}
                  {i < all.length - 1 ? ". " : ""}
                </span>
              ))}
            </h1>
            <p className="max-w-2xl text-lg text-pretty text-muted-foreground">{siteConfig.promise}</p>
            <div className="flex flex-wrap gap-3 pt-2">
              <Button asChild size="lg">
                <Link href="/login">
                  Open your dashboard <ArrowRight data-icon="inline-end" />
                </Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <a href="#how-it-works">How it works</a>
              </Button>
            </div>
          </div>
        </section>

        <section id="how-it-works" className="border-y bg-card">
          <div className="mx-auto grid max-w-6xl gap-px bg-border sm:grid-cols-3">
            {pillars.map(({ verb, icon: Icon, text }) => (
              <div key={verb} className="space-y-3 bg-card px-5 py-10 sm:px-8">
                <span className="grid size-11 place-items-center rounded-xl bg-secondary text-primary">
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <h2 className="text-xl font-bold">{verb}.</h2>
                <p className="text-sm text-pretty text-muted-foreground">{text}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-5 py-20 sm:px-8">
          <h2 className="max-w-xl text-2xl font-bold text-balance sm:text-3xl">
            Not a bill checker — your own electricity record.
          </h2>
          <div className="mt-10 grid gap-5 sm:grid-cols-2">
            {features.map(({ icon: Icon, title, text }) => (
              <div key={title} className="flex gap-4 rounded-2xl border bg-card p-6 shadow-card">
                <Icon className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
                <div className="space-y-1">
                  <h3 className="font-semibold">{title}</h3>
                  <p className="text-sm text-muted-foreground">{text}</p>
                </div>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-5 py-8 text-xs text-muted-foreground sm:flex-row sm:justify-between sm:px-8">
          <p>© {siteConfig.name}. Independent — not affiliated with any electricity provider.</p>
          <p>Estimates are never official bills.</p>
        </div>
      </footer>
    </div>
  );
}
