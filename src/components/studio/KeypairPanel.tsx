'use client';

import { useEffect, useRef, useState } from 'react';
import { exportRawPublicKey, webCryptoOps } from '@/lib/crypto-utils';
import {
  exportPublicKeyText,
  loadOrGenerateKeypair,
} from '@/lib/keypair-store';
import { isPinned, listPins, pinIssuer, unpinIssuer } from '@/lib/pin-store';
import { groupFingerprint } from '@/lib/sheet-layout';

/**
 * One shared load per page session. React StrictMode mounts effects twice in
 * development; without this guard two keypairs could be generated and only
 * one persisted.
 */
let sharedKeypair: Promise<CryptoKeyPair> | null = null;

export function loadStudioKeypair(): Promise<CryptoKeyPair> {
  if (!sharedKeypair) {
    sharedKeypair = loadOrGenerateKeypair().catch((error: unknown) => {
      sharedKeypair = null;
      throw error;
    });
  }
  return sharedKeypair;
}

export interface KeypairPanelProps {
  onKeypairChange?: (keypair: CryptoKeyPair | null) => void;
  onFingerprintChange?: (fingerprint: string | null) => void;
}

type Notice = { ok: boolean; text: string };

const PILL_BASE =
  'inline-flex items-center justify-center rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-40';
const PILL_OUTLINE = `${PILL_BASE} min-h-10 border border-ink/30 px-3 py-1.5 font-sans text-[11px] font-medium text-ink hover:border-ink hover:bg-ink hover:text-paper`;
const PILL_PRIMARY = `${PILL_BASE} min-h-10 bg-ink px-4 py-1.5 font-sans text-[11px] font-medium text-paper hover:bg-accent`;

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

function describeError(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = String((error as { code: unknown }).code);
    const message = error instanceof Error ? error.message : 'Unknown error';
    return `${code} — ${message}`;
  }
  return error instanceof Error ? error.message : String(error);
}

async function fingerprintFor(keypair: CryptoKeyPair): Promise<string> {
  const raw = await exportRawPublicKey(keypair.publicKey);
  const digest = await webCryptoOps.hash(raw);
  return toHex(digest).slice(0, 16);
}

function downloadText(text: string, filename: string): void {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function KeypairPanel({ onKeypairChange, onFingerprintChange }: KeypairPanelProps) {
  const [fingerprint, setFingerprint] = useState<string | null>(null);
  const [pinned, setPinned] = useState(false);
  const [pinCount, setPinCount] = useState(0);
  const [label, setLabel] = useState('LOCAL ISSUER');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [retryToken, setRetryToken] = useState(0);

  const onKeypairChangeRef = useRef(onKeypairChange);
  const onFingerprintChangeRef = useRef(onFingerprintChange);

  useEffect(() => {
    onKeypairChangeRef.current = onKeypairChange;
  }, [onKeypairChange]);

  useEffect(() => {
    onFingerprintChangeRef.current = onFingerprintChange;
  }, [onFingerprintChange]);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError(null);

      try {
        const keypair = await loadStudioKeypair();
        if (cancelled) return;

        const nextFingerprint = await fingerprintFor(keypair);
        if (cancelled) return;

        setFingerprint(nextFingerprint);
        setPinned(isPinned(nextFingerprint));
        setPinCount(listPins().length);
        onKeypairChangeRef.current?.(keypair);
        onFingerprintChangeRef.current?.(nextFingerprint);
      } catch (caught) {
        if (cancelled) return;
        setFingerprint(null);
        setPinned(false);
        setPinCount(0);
        setError(describeError(caught));
        onKeypairChangeRef.current?.(null);
        onFingerprintChangeRef.current?.(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();

    return () => {
      cancelled = true;
    };
  }, [retryToken]);

  async function handleCopy() {
    if (!fingerprint) return;
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error('Clipboard API unavailable in this browser');
      }
      await navigator.clipboard.writeText(fingerprint);
      setNotice({ ok: true, text: 'Fingerprint copied' });
    } catch (caught) {
      setNotice({ ok: false, text: `Copy failed — ${describeError(caught)}` });
    }
  }

  async function handleExportPublicKey() {
    try {
      const text = await exportPublicKeyText();
      downloadText(text, 'tiles-pubkey.pub');
      setNotice({ ok: true, text: 'Public key exported / tiles-pubkey.pub' });
    } catch (caught) {
      setNotice({ ok: false, text: `Export failed — ${describeError(caught)}` });
    }
  }

  function handlePinToggle() {
    if (!fingerprint) return;
    try {
      if (pinned) {
        unpinIssuer(fingerprint);
        setPinned(false);
        setNotice({ ok: true, text: 'Issuer unpinned' });
      } else {
        const cleanLabel = label.trim() || 'LOCAL ISSUER';
        pinIssuer(fingerprint, cleanLabel);
        setPinned(true);
        setNotice({ ok: true, text: `Issuer pinned / ${cleanLabel.toUpperCase()}` });
      }
      setPinCount(listPins().length);
    } catch (caught) {
      setNotice({ ok: false, text: `Pin store failed — ${describeError(caught)}` });
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-rule pb-3">
        <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted">
          ED25519 / LOCAL KEY
        </span>
        <span
          className={`font-mono text-[9px] uppercase tracking-[0.14em] ${
            error ? 'text-accent' : 'text-muted'
          }`}
        >
          {loading ? 'Loading' : error ? 'Keypair error' : pinned ? 'Pinned' : 'Not pinned'}
        </span>
      </div>

      {loading ? (
        <p className="mt-4 font-mono text-[9px] uppercase tracking-[0.14em] text-muted">
          Loading local keypair
        </p>
      ) : null}

      {error ? (
        <div
          className="mt-4 border border-accent/40 bg-accent/5 px-3 py-3 font-mono text-[9px] uppercase leading-relaxed tracking-[0.06em] text-accent"
          role="alert"
        >
          <p className="break-words">{error}</p>
          <button
            type="button"
            className={`${PILL_BASE} mt-3 min-h-10 border border-accent/40 px-3 py-1.5 font-sans text-[11px] font-medium text-accent hover:bg-accent hover:text-paper`}
            onClick={() => {
              setNotice(null);
              setRetryToken((token) => token + 1);
            }}
          >
            Retry keypair
          </button>
        </div>
      ) : null}

      {!loading && !error && fingerprint ? (
        <>
          <div className="mt-4 border border-rule bg-white px-4 py-3">
            <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted">ISSUER</p>
            <p className="mt-1 select-all break-all font-mono text-sm leading-relaxed tracking-[0.06em] text-ink">
              {groupFingerprint(fingerprint)}
            </p>
            <p className="mt-2 font-mono text-[9px] uppercase tracking-[0.1em] text-muted">
              SHA-256 / 16 HEX / LOCAL ONLY / PINS {String(pinCount).padStart(3, '0')}
            </p>
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={PILL_OUTLINE} onClick={() => void handleCopy()}>
              Copy fingerprint
            </button>
            <button
              type="button"
              className={PILL_OUTLINE}
              onClick={() => void handleExportPublicKey()}
            >
              Export .pub
            </button>
            <button
              type="button"
              className={pinned ? PILL_OUTLINE : PILL_PRIMARY}
              onClick={handlePinToggle}
            >
              {pinned ? 'Unpin issuer' : 'Pin issuer'}
            </button>
          </div>

          {!pinned ? (
            <div className="mt-4">
              <label
                className="block font-mono text-[9px] uppercase tracking-[0.16em] text-muted"
                htmlFor="tiles-pin-label"
              >
                PIN LABEL
              </label>
              <input
                id="tiles-pin-label"
                className="mt-1.5 min-h-11 w-full border border-rule bg-white px-3 py-2 font-sans text-sm text-ink placeholder:text-muted/60 focus:border-ink focus:outline-none"
                type="text"
                value={label}
                maxLength={80}
                onChange={(event) => setLabel(event.target.value)}
                spellCheck={false}
                autoComplete="off"
              />
            </div>
          ) : null}
        </>
      ) : null}

      {notice ? (
        <p
          className={`mt-4 break-words border px-3 py-2 font-mono text-[9px] uppercase leading-relaxed tracking-[0.08em] ${
            notice.ok
              ? 'border-rule bg-surface text-ink'
              : 'border-accent/40 bg-accent/5 text-accent'
          }`}
          role={notice.ok ? 'status' : 'alert'}
        >
          {notice.text}
        </p>
      ) : null}
    </div>
  );
}

export default KeypairPanel;
