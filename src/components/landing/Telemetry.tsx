import type { TrustState } from '@/lib/fiche-codec';

export interface TelemetryProps {
  rawBytes: number;
  compressedBytes: number;
  collected: number;
  total: number;
  trust: TrustState | null;
  networkRequests?: number;
}

function bytes(value: number): string {
  return value.toLocaleString('en-US');
}

function trustLabel(trust: TrustState | null): string {
  switch (trust) {
    case 'pinned':
      return 'SIG OK · PINNED';
    case 'self-signed':
      return 'SIG OK · SELF-SIGNED';
    case 'anonymous':
      return 'UNVERIFIED — NO PUBKEY';
    case 'tampered':
      return 'SIGNATURE MISMATCH';
    case 'incomplete':
      return 'FRAMES LOCKING';
    default:
      return 'WAITING FOR OPTICAL INPUT';
  }
}

function trustClass(trust: TrustState | null): string {
  if (trust === 'tampered' || trust === 'anonymous' || trust === 'self-signed') {
    return 'text-accent';
  }
  if (trust === 'pinned') return 'text-ink font-medium';
  return 'text-muted';
}

export function Telemetry({
  rawBytes,
  compressedBytes,
  collected,
  total,
  trust,
  networkRequests = 0,
}: TelemetryProps) {
  const ratio = rawBytes > 0 ? Math.round((1 - compressedBytes / rawBytes) * 100) : 0;

  return (
    <div className="border border-rule bg-surface p-4 font-mono text-[11px]">
      <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
        <p>
          <span className="text-muted">INK      :</span>{' '}
          <span className="text-ink">{bytes(compressedBytes)} B</span>
        </p>
        <p>
          <span className="text-muted">RAW      :</span>{' '}
          <span className="text-ink">{bytes(rawBytes)} B</span>
        </p>
        <p>
          <span className="text-muted">COMPRESS :</span>{' '}
          <span className="text-ink">{ratio}%</span>
        </p>
        <p>
          <span className="text-muted">FRAMES   :</span>{' '}
          <span className="text-ink">
            {String(collected).padStart(3, '0')} / {String(total).padStart(3, '0')}
          </span>
        </p>
        <p className="sm:col-span-2">
          <span className="text-muted">TRUST    :</span>{' '}
          <span className={trustClass(trust)}>{trustLabel(trust)}</span>
        </p>
        <p className="sm:col-span-2">
          <span className="text-muted">NETWORK  :</span>{' '}
          <span className="text-ink">{networkRequests} REQUESTS</span>
        </p>
      </div>
    </div>
  );
}
