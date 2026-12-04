'use client';

import type { DecodeResult } from '@/lib/fiche-codec';
import { groupHex } from '@/lib/chunk-collector';
import { ChunkProgress } from './ChunkProgress';

interface TrustSealProps {
  result: DecodeResult;
  className?: string;
}

const BASE = 'border px-3 py-2 font-mono';
const VERIFIED = 'border-ink bg-surface text-ink';
const UNVERIFIED = 'border-rule bg-surface text-accent';
const FAIL = 'border-accent bg-accent/5 text-accent';

function sealMark(tone: string): string {
  return `inline-block h-2 w-2 border ${tone}`;
}

/**
 * Trust state is driven only by the codec result, never by page content.
 * An incomplete scan is a progress state, never a tamper accusation.
 */
export function TrustSeal({ result, className = '' }: TrustSealProps) {
  if (result.status === 'incomplete') {
    return (
      <div className={className}>
        <ChunkProgress collected={result.collected} total={result.total} />
      </div>
    );
  }

  if (result.status === 'tampered') {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className={`${BASE} ${FAIL} ${className}`}
      >
        <p className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.12em]">
          <span aria-hidden="true" className={sealMark('border-accent')} />
          INTEGRITY FAILURE — SIGNATURE MISMATCH
        </p>
        <p className="mt-1 pl-4 text-[10px] uppercase tracking-[0.08em] text-accent/80">
          REASON : {result.reason}
        </p>
      </div>
    );
  }

  if (result.status === 'anonymous') {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className={`${BASE} ${UNVERIFIED} ${className}`}
      >
        <p className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.12em]">
          <span aria-hidden="true" className={sealMark('border-accent')} />
          UNVERIFIED — NO PUBKEY
        </p>
        <p className="mt-1 pl-4 text-[10px] uppercase tracking-[0.08em] text-accent/80">
          ISSUER : [NONE]
        </p>
      </div>
    );
  }

  if (result.trust === 'pinned') {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className={`${BASE} ${VERIFIED} ${className}`}
      >
        <p className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.12em]">
          <span aria-hidden="true" className={sealMark('border-ink bg-ink')} />
          SIG OK · PINNED
        </p>
        <p className="mt-1 pl-4 text-[10px] uppercase tracking-[0.08em] text-ink/70">
          ISSUER : {groupHex(result.issuerFingerprint)}
        </p>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className={`${BASE} ${UNVERIFIED} ${className}`}
    >
      <p className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.12em]">
        <span aria-hidden="true" className={sealMark('border-accent')} />
        SIG OK · SELF-SIGNED
      </p>
      <p className="mt-1 break-all pl-4 text-[10px] uppercase tracking-[0.08em] text-accent/80">
        ISSUER : {groupHex(result.issuerFingerprint)}
      </p>
    </div>
  );
}
