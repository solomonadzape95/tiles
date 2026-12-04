import { HeroReader } from '@/components/landing/HeroReader';
import { TimelineMarquee } from '@/components/landing/TimelineMarquee';
import { TilesMark, TilesWordmark } from '@/components/brand/TilesWordmark';

const NAV = [
  { label: 'system', href: '#system' },
  { label: 'timeline', href: '#timeline' },
  { label: 'reader', href: '/reader' },
  { label: 'studio', href: '/studio' },
];

const PRODUCTS = [
  {
    name: 'Micro-zine',
    image: '/demo/indie-zine-a6.png',
    description: 'A short publication that survives the feed.',
    spec: 'Markdown + SVG / 1 card',
    href: '/reader',
  },
  {
    name: 'Offline dossier',
    image: '/demo/medical-dossier-a6.png',
    description: 'Emergency records, signed and verifiable in Airplane Mode.',
    spec: 'Ed25519 / verified or rejected',
    href: '/reader',
  },
  {
    name: 'Field manual',
    image: '/demo/field-manual-a6.png',
    description: 'The reference you can still read when the network is gone.',
    spec: 'High contrast / local search',
    href: '/reader',
  },
  {
    name: '100-year archive',
    image: '/demo/year-archive-a6.png',
    description: 'A file tree with no server, no account, and no renewal date.',
    spec: 'Multi-file / local export',
    href: '/reader',
  },
];

const BUTTON =
  'inline-flex min-h-12 items-center justify-center rounded-full px-7 py-3 font-sans text-[15px] font-normal tracking-[-0.01em] transition-colors';
const BUTTON_PRIMARY = `${BUTTON} bg-ink text-paper hover:bg-accent`;
const BUTTON_SECONDARY = `${BUTTON} border border-ink/30 text-ink hover:border-ink hover:bg-ink hover:text-paper`;

export default function Home() {
  return (
    <main className="min-h-screen bg-paper text-ink">
      <header className="border-b border-rule px-5 md:px-8">
        <div className="mx-auto flex max-w-[1500px] items-center justify-between gap-8 py-5">
          <a href="/" aria-label="TILES home">
            <TilesWordmark />
          </a>

          <nav aria-label="Primary" className="hidden items-center gap-10 md:flex">
            {NAV.map((item) => (
              <a
                key={item.label}
                href={item.href}
                className="font-sans text-[18px] font-light tracking-[-0.015em] text-ink transition-colors hover:text-accent"
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-4">
            <a
              href="/reader"
              className="hidden font-sans text-[15px] font-light text-muted underline underline-offset-4 hover:text-ink sm:inline"
            >
              Scan a card
            </a>
            <TilesMark />
          </div>
        </div>
      </header>

      <section className="px-5 pt-14 md:px-8 md:pt-24">
        <div className="mx-auto max-w-[1400px] text-center">
          <h1 className="mx-auto font-sans text-[clamp(3.75rem,10.5vw,10rem)] font-light leading-[0.88] tracking-[-0.035em] text-ink">
            the file is
            <br />
            the artefact.
          </h1>
          <p className="mt-8 font-sans text-[18px] font-light tracking-[-0.01em] text-muted md:text-[22px]">
            Printable. Signed. Server-free.
          </p>
          <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
            <a href="/studio" className={BUTTON_PRIMARY}>
              Make a card
            </a>
            <a href="/reader" className={BUTTON_SECONDARY}>
              Scan a card
            </a>
          </div>
        </div>

        <div className="relative mx-auto mt-14 max-w-[1500px] overflow-hidden bg-ink md:mt-20">
          <div
            className="relative h-[440px] sm:h-[580px] lg:h-[760px]"
            style={{
              backgroundImage: 'repeating-conic-gradient(#1b1b1b 0% 25%, #0e0e0e 0% 50%)',
              backgroundSize: '26px 26px',
            }}
          >
            <img
              src="/demo/indie-zine-a6.png"
              alt="Sun stock card for the Signal Lost micro-zine"
              className="hero-rise absolute left-[-8%] top-[17%] z-10 w-[54%] -rotate-6 shadow-[0_30px_80px_rgba(0,0,0,0.45)] sm:left-[2%] sm:w-[34%]"
              style={{ animationDelay: '120ms' }}
            />
            <img
              src="/demo/medical-dossier-a6.png"
              alt="Cobalt stock card for an offline medical dossier"
              className="hero-rise absolute left-[23%] top-[4%] z-20 w-[56%] rotate-1 shadow-[0_30px_80px_rgba(0,0,0,0.5)] sm:left-[33%] sm:w-[34%]"
            />
            <img
              src="/demo/field-manual-a6.png"
              alt="Acid stock card for the Blackout Protocol field manual"
              className="hero-rise absolute right-[-9%] top-[19%] z-10 w-[52%] rotate-6 shadow-[0_30px_80px_rgba(0,0,0,0.45)] sm:right-[1%] sm:w-[32%]"
              style={{ animationDelay: '200ms' }}
            />
            <img
              src="/demo/year-archive-a6.png"
              alt="Paper stock card for the 100-year archive"
              className="hero-rise absolute bottom-[-16%] left-[6%] z-30 hidden w-[38%] -rotate-3 shadow-[0_28px_70px_rgba(0,0,0,0.5)] sm:block sm:bottom-[-11%] sm:left-[12%] sm:w-[26%]"
              style={{ animationDelay: '320ms' }}
            />
            <img
              src="/demo/tampered-dossier-a6.png"
              alt="Dither stock card for a tampered dossier"
              className="hero-rise absolute bottom-[-14%] right-[4%] z-30 w-[38%] rotate-4 shadow-[0_28px_70px_rgba(0,0,0,0.55)] sm:bottom-[-10%] sm:right-[10%] sm:w-[24%]"
              style={{ animationDelay: '380ms' }}
            />
          </div>
        </div>
      </section>

      <section id="system" className="px-5 pt-20 md:px-8 md:pt-28">
        <div className="mx-auto max-w-[1500px]">
          <h2 className="max-w-[22ch] font-sans text-[clamp(2.5rem,6vw,5rem)] font-light leading-[0.95] tracking-[-0.04em] text-ink">
            Four things you can print.
          </h2>

          <div className="mt-10 grid grid-cols-1 gap-px bg-rule sm:grid-cols-2">
            {PRODUCTS.map((product) => (
              <article
                key={product.name}
                className="grid grid-cols-1 bg-paper xl:grid-cols-[1fr_0.9fr]"
              >
                <div className="flex items-center justify-center bg-surface p-6 md:p-8">
                  <img
                    src={product.image}
                    alt={`${product.name} card`}
                    className="w-full max-w-[300px] shadow-[0_20px_50px_rgba(17,17,17,0.16)]"
                    loading="lazy"
                  />
                </div>

                <div className="flex flex-col justify-between p-5 md:p-7">
                  <div>
                    <h3 className="font-sans text-[30px] font-light leading-[1.05] tracking-[-0.035em] text-ink md:text-[38px]">
                      {product.name}
                    </h3>
                    <p className="mt-3 max-w-[28ch] font-sans text-[15px] leading-relaxed text-muted">
                      {product.description}
                    </p>
                  </div>

                  <div className="mt-8">
                    <p className="font-mono text-[11px] tracking-normal text-muted">
                      {product.spec}
                    </p>
                    <a
                      href={product.href}
                      className="mt-4 inline-flex min-h-10 items-center justify-center rounded-full border border-ink/30 px-5 py-2 font-sans text-[13px] font-normal text-ink transition-colors hover:border-ink hover:bg-ink hover:text-paper"
                    >
                      Open card
                    </a>
                  </div>
                </div>
              </article>
            ))}
          </div>

          <p className="mt-5 font-sans text-[14px] text-muted">
            The dossier set includes one deliberately tampered card. The signature check fails.
          </p>
        </div>
      </section>

      <div id="timeline" className="mt-20 md:mt-28">
        <TimelineMarquee />
      </div>

      <section id="reader" className="px-5 py-20 md:px-8 md:py-28">
        <div className="mx-auto max-w-[1500px]">
          <div className="flex flex-wrap items-end justify-between gap-5">
            <h2 className="font-sans text-[clamp(2.5rem,6vw,5rem)] font-light leading-[0.95] tracking-[-0.04em] text-ink">
              Read it back.
            </h2>
            <p className="max-w-[32ch] font-sans text-[15px] leading-relaxed text-muted">
              Drop a card or use the camera. Every byte stays on the device.
            </p>
          </div>
          <div className="mt-8">
            <HeroReader />
          </div>
        </div>
      </section>

      <footer className="border-t border-rule">
        <div className="mx-auto flex max-w-[1500px] flex-col gap-5 px-5 py-8 md:flex-row md:items-center md:justify-between md:px-8">
          <div className="flex items-center gap-3">
            <TilesMark />
            <span className="font-sans text-[15px] font-light text-muted">TILES / 2026</span>
          </div>
          <nav aria-label="Footer" className="flex flex-wrap gap-6 font-sans text-[15px] font-light">
            <a href="#system" className="text-ink underline underline-offset-4 hover:text-accent">
              System
            </a>
            <a href="/studio" className="text-ink underline underline-offset-4 hover:text-accent">
              Studio
            </a>
            <a href="/reader" className="text-ink underline underline-offset-4 hover:text-accent">
              Reader
            </a>
          </nav>
        </div>
      </footer>
    </main>
  );
}
