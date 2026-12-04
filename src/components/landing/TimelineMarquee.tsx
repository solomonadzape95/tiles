'use client';

import { Fragment, useState } from 'react';
import { TIMELINE, type TimelineMoment } from '@/data/timeline';

type ArtKind = 'sun' | 'cobalt' | 'acid' | 'paper' | 'dither' | 'mark' | 'checker';

interface TimelineArt {
  kind: ArtKind;
  offset: string;
}

const ART_AFTER: Record<number, TimelineArt> = {
  1: { kind: 'sun', offset: 'md:pt-16' },
  2: { kind: 'mark', offset: 'md:pt-0' },
  3: { kind: 'cobalt', offset: 'md:pt-28' },
  4: { kind: 'checker', offset: 'md:pt-10' },
  5: { kind: 'acid', offset: 'md:pt-24' },
  6: { kind: 'paper', offset: 'md:pt-4' },
  7: { kind: 'dither', offset: 'md:pt-20' },
};

const CARD_ART: Record<
  Exclude<ArtKind, 'mark' | 'checker'>,
  { src: string; alt: string; width: string; rotate: string }
> = {
  sun: {
    src: '/demo/indie-zine-a6.png',
    alt: 'Sun stock Signal Lost card',
    width: 'w-[190px] md:w-[240px]',
    rotate: '-rotate-6',
  },
  cobalt: {
    src: '/demo/medical-dossier-a6.png',
    alt: 'Cobalt stock medical dossier card',
    width: 'w-[200px] md:w-[250px]',
    rotate: 'rotate-4',
  },
  acid: {
    src: '/demo/field-manual-a6.png',
    alt: 'Acid stock field manual card',
    width: 'w-[185px] md:w-[235px]',
    rotate: '-rotate-3',
  },
  paper: {
    src: '/demo/year-archive-a6.png',
    alt: 'Paper stock archive card',
    width: 'w-[195px] md:w-[245px]',
    rotate: 'rotate-6',
  },
  dither: {
    src: '/demo/tampered-dossier-a6.png',
    alt: 'Dither stock tampered dossier card',
    width: 'w-[185px] md:w-[230px]',
    rotate: '-rotate-4',
  },
};

const OFFSETS = [
  'md:pt-0',
  'md:pt-20',
  'md:pt-8',
  'md:pt-28',
  'md:pt-14',
  'md:pt-24',
  'md:pt-4',
  'md:pt-16',
];

function TimelineEntry({ moment, index }: { moment: TimelineMoment; index: number }) {
  return (
    <article className={`w-[260px] shrink-0 md:w-[320px] ${OFFSETS[index % OFFSETS.length]}`}>
      <p className="font-sans text-[76px] font-light leading-[0.8] tracking-[-0.06em] text-ink md:text-[104px]">
        {moment.year}
      </p>
      <h3 className="mt-6 font-sans text-[25px] font-light leading-[1.05] tracking-[-0.03em] text-ink md:text-[31px]">
        {moment.title}
      </h3>
      <p className="mt-4 max-w-[27ch] font-sans text-[15px] leading-relaxed text-muted">
        {moment.body}
      </p>
    </article>
  );
}

function TimelineGraphic({ art }: { art: TimelineArt }) {
  if (art.kind === 'mark') {
    return (
      <div aria-hidden="true" className={`shrink-0 ${art.offset}`}>
        <div className="flex h-[190px] w-[190px] items-center justify-center bg-ink font-sans text-[112px] font-semibold leading-none text-paper md:h-[230px] md:w-[230px] md:text-[138px]">
          T
        </div>
      </div>
    );
  }

  if (art.kind === 'checker') {
    return (
      <div aria-hidden="true" className={`shrink-0 ${art.offset}`}>
        <div
          className="flex h-[240px] w-[200px] items-center justify-center bg-ink md:h-[290px] md:w-[240px]"
          style={{
            backgroundImage: 'repeating-conic-gradient(#1b1b1b 0% 25%, #0e0e0e 0% 50%)',
            backgroundSize: '18px 18px',
          }}
        >
          <div className="flex h-[96px] w-[96px] items-center justify-center bg-amber font-sans text-[58px] font-semibold leading-none text-ink md:h-[112px] md:w-[112px] md:text-[68px]">
            T
          </div>
        </div>
      </div>
    );
  }

  const card = CARD_ART[art.kind];
  return (
    <div aria-hidden="true" className={`shrink-0 ${art.offset}`}>
      <img
        src={card.src}
        alt=""
        loading="lazy"
        className={`${card.width} ${card.rotate} shadow-[0_24px_60px_rgba(17,17,17,0.18)]`}
      />
    </div>
  );
}

function TimelineGroup({ duplicate = false }: { duplicate?: boolean }) {
  return (
    <div
      aria-hidden={duplicate || undefined}
      className={`flex shrink-0 items-start gap-12 pr-12 md:gap-16 md:pr-16 ${
        duplicate ? 'motion-reduce:hidden' : ''
      }`}
    >
      {TIMELINE.map((moment, index) => (
        <Fragment key={`${duplicate ? 'copy-' : ''}${moment.year}`}>
          <TimelineEntry moment={moment} index={index} />
          {ART_AFTER[index] ? <TimelineGraphic art={ART_AFTER[index]} /> : null}
        </Fragment>
      ))}
    </div>
  );
}

export function TimelineMarquee() {
  const [paused, setPaused] = useState(false);

  return (
    <section aria-label="Timeline of optical memory" className="border-y border-rule bg-paper text-ink">
      <style>{`
        @keyframes tiles-marquee {
          from {
            transform: translateX(0);
          }
          to {
            transform: translateX(-50%);
          }
        }

        @media (prefers-reduced-motion: reduce) {
          .tiles-marquee {
            animation: none !important;
          }
        }
      `}</style>

      <div className="mx-auto flex max-w-[1500px] flex-wrap items-end justify-between gap-4 px-5 pb-8 pt-10 md:px-8 md:pt-14">
        <h2 className="font-sans text-[clamp(2.5rem,6vw,5rem)] font-light leading-[0.95] tracking-[-0.04em] text-ink">
          Small enough to keep.
        </h2>
        <button
          type="button"
          onClick={() => setPaused((current) => !current)}
          aria-pressed={paused}
          className="font-sans text-[15px] font-light text-muted underline underline-offset-4 hover:text-ink"
        >
          {paused ? 'Play' : 'Pause'}
        </button>
      </div>

      <div className="overflow-hidden border-t border-rule motion-reduce:overflow-x-auto">
        <div
          className="tiles-marquee flex w-max animate-[tiles-marquee_70s_linear_infinite] items-start px-5 py-12 md:px-8 md:py-16"
          style={{ animationPlayState: paused ? 'paused' : 'running' }}
        >
          <TimelineGroup />
          <TimelineGroup duplicate />
        </div>
      </div>
    </section>
  );
}
