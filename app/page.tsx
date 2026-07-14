import Image from "next/image";
import Link from "next/link";
import { CatalogLabel, InfoTag, PixelStar } from "@/components/zine";

const stickers = [
  { src: "/brand/sticker1.png", tilt: "-6deg" },
  { src: "/brand/sticker2.png", tilt: "4deg" },
  { src: "/brand/sticker3.png", tilt: "-3deg" },
];

// Duplicated so the marquee loops seamlessly
const marquee = [...stickers, ...stickers, ...stickers];

// Star sparkles scattered in the hero. `t`/`l` are percentages, `s` is px size.
const HERO_STARS = [
  { t: "8%", l: "6%", s: 26, r: -12 },
  { t: "12%", l: "88%", s: 20, r: 8 },
  { t: "38%", l: "3%", s: 34, r: 24 },
  { t: "42%", l: "94%", s: 22, r: -8 },
  { t: "66%", l: "12%", s: 18, r: 12 },
  { t: "72%", l: "82%", s: 28, r: -16 },
  { t: "84%", l: "48%", s: 16, r: 0 },
];

export default function Home() {
  return (
    <div className="flex flex-1 flex-col">
      {/* Hero */}
      <section className="relative overflow-hidden">
        <div className="absolute inset-0">
          <Image
            src="/brand/bg.png"
            alt=""
            fill
            priority
            className="object-cover object-center opacity-70"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-bg/60 via-bg/30 to-bg" />
        </div>

        {/* Corner info tag — mimics the QR block in the reference */}
        <InfoTag
          eyebrow="/// vol.01"
          title={"FREE AI\nSTICKER STUDIO"}
          className="absolute top-4 right-4 z-20 whitespace-pre-line"
        />

        {/* Sparkle stars */}
        {HERO_STARS.map((s, i) => (
          <PixelStar
            key={i}
            size={s.s}
            className="absolute z-10 text-accent"
            style={{
              top: s.t,
              left: s.l,
              transform: `rotate(${s.r}deg)`,
            }}
          />
        ))}

        {/* Floating catalog labels */}
        <CatalogLabel
          className="absolute left-6 top-24 z-10 rotate-[-4deg]"
          style={{ transform: "rotate(-4deg)" }}
        >
          sticker/01
        </CatalogLabel>
        <CatalogLabel
          className="absolute right-8 top-48 z-10"
          style={{ transform: "rotate(6deg)" }}
        >
          vol/16 · issue.one
        </CatalogLabel>

        <div className="relative z-10 mx-auto flex max-w-5xl flex-col items-center px-6 pt-16 pb-24 text-center sm:pt-24 sm:pb-32">
          <div className="mb-8 flex items-center gap-2 rounded-full bg-paper px-4 py-1.5 font-mono text-xs uppercase tracking-widest text-ink pixel-border">
            <span className="inline-block h-2 w-2 rounded-full bg-accent" />
            StickerPack · v0.1 · free while we&rsquo;re cooking
          </div>

          {/* Editorial mixed-weight headline */}
          <h1 className="font-display text-6xl font-bold leading-[0.9] tracking-tight sm:text-8xl">
            Any photo.
            <br />
            <span className="italic">Instant </span>
            <span className="relative inline-block">
              <span className="relative z-10 bg-accent px-3 text-ink">
                sticker.
              </span>
            </span>
          </h1>

          <p className="mt-6 max-w-xl text-lg text-ink/70 sm:text-xl">
            Snap it or upload it. We cut out the subject, wrap it in a chunky
            white outline, and dither it into something you&rsquo;ll actually
            want to post.
          </p>

          <div className="mt-10 flex flex-col items-center gap-3 sm:flex-row">
            <Link
              href="/create"
              className="pixel-border inline-flex h-14 items-center justify-center gap-2 rounded-full bg-ink px-8 font-mono text-sm uppercase tracking-widest text-paper transition-transform hover:-translate-y-0.5"
            >
              <PixelStar size={14} className="text-accent" />
              Make a sticker →
            </Link>
            <span className="font-mono text-xs uppercase tracking-widest text-ink/60">
              no signup · runs in your browser
            </span>
          </div>

          {/* Stickers on the hero */}
          <div className="relative mt-16 h-[280px] w-full max-w-3xl sm:h-[340px]">
            {stickers.map((s, i) => (
              <div
                key={i}
                className="absolute top-1/2 left-1/2 sticker-shadow"
                style={{
                  transform: `translate(-50%, -50%) translateX(${
                    (i - 1) * 180
                  }px) rotate(${s.tilt})`,
                }}
              >
                <Image
                  src={s.src}
                  alt=""
                  width={220}
                  height={280}
                  className="h-[240px] w-auto sm:h-[300px]"
                />
              </div>
            ))}
            {/* Tiny stars punctuating the sticker cluster */}
            <PixelStar
              size={20}
              className="absolute top-4 left-8 text-ink"
            />
            <PixelStar
              size={16}
              className="absolute bottom-4 right-14 text-ink"
            />
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="paper-grain relative border-t-2 border-ink/10 py-20">
        <PixelStar
          size={22}
          className="absolute right-8 top-10 text-accent"
        />
        <div className="mx-auto max-w-5xl px-6">
          <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-widest text-ink/60">
            <PixelStar size={12} className="text-accent" />
            /// how it works
          </div>
          <h2 className="mt-2 font-display text-4xl font-bold sm:text-5xl">
            Three passes. <span className="italic text-ink/60">That&rsquo;s it.</span>
          </h2>

          <div className="mt-12 grid gap-6 sm:grid-cols-3">
            {[
              {
                n: "01",
                title: "Cut out",
                body: "Background disappears. Runs on-device — your photo never leaves your browser.",
              },
              {
                n: "02",
                title: "Wrap in white",
                body: "A chunky sticker outline hugs the subject. Adjustable if you like it thicker.",
              },
              {
                n: "03",
                title: "Dither it",
                body: "1-bit Bayer dither on the subject. Retro, crisp, feed-ready.",
              },
            ].map((step) => (
              <div
                key={step.n}
                className="pixel-border relative rounded-2xl bg-paper p-6"
              >
                <PixelStar
                  size={14}
                  className="absolute -top-2 -right-2 text-accent"
                />
                <div className="font-mono text-xs text-ink/60">
                  step/{step.n}
                </div>
                <h3 className="mt-2 font-display text-2xl font-bold">
                  {step.title}
                </h3>
                <p className="mt-2 text-ink/70">{step.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Marquee of demo stickers */}
      <section className="overflow-hidden border-t-2 border-ink/10 bg-ink py-10 text-paper">
        <div className="mb-6 flex items-center justify-between px-6 font-mono text-xs uppercase tracking-widest">
          <span className="flex items-center gap-2">
            <PixelStar size={12} className="text-accent" />
            /// examples from the DogSpotter beta
          </span>
          <span className="text-paper/60">scroll →</span>
        </div>
        <div className="flex w-max drift gap-8">
          {marquee.map((s, i) => (
            <div key={i} className="h-40 w-40 shrink-0 sm:h-48 sm:w-48">
              <Image
                src={s.src}
                alt=""
                width={220}
                height={220}
                className="h-full w-full object-contain"
              />
            </div>
          ))}
        </div>
      </section>

      {/* CTA */}
      <section className="relative py-24">
        <PixelStar
          size={30}
          className="absolute left-10 top-16 text-accent"
        />
        <PixelStar
          size={22}
          className="absolute right-12 bottom-20 text-accent"
        />
        <div className="mx-auto max-w-3xl px-6 text-center">
          <h2 className="font-display text-4xl font-bold sm:text-5xl">
            Go make a <span className="italic">sticker.</span>
          </h2>
          <p className="mt-4 text-ink/70">
            First 12 are free. After that, still free. We&rsquo;ll tell you
            when that changes.
          </p>
          <Link
            href="/create"
            className="pixel-border mt-8 inline-flex h-14 items-center justify-center gap-2 rounded-full bg-accent px-8 font-mono text-sm uppercase tracking-widest text-ink transition-transform hover:-translate-y-0.5"
          >
            <PixelStar size={14} className="text-ink" />
            Start now →
          </Link>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t-2 border-ink/10 py-8">
        <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-3 px-6 font-mono text-xs uppercase tracking-widest text-ink/50 sm:flex-row">
          <span>StickerPack · a DogSpotter joint</span>
          <span>runs 100% in your browser · nothing uploaded</span>
        </div>
      </footer>
    </div>
  );
}
