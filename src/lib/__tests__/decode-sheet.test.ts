import { describe, expect, it } from 'vitest';
import { decodeChunks } from '../decode-sheet';
import { DEMO_FICHES } from '@/data/demo-fiches';

describe('decodeChunks', () => {
  it('decodes a demo fiche and reports telemetry stats', async () => {
    const fiche = DEMO_FICHES.find((candidate) => candidate.id === 'medical-dossier');
    expect(fiche).toBeDefined();
    const decoded = await decodeChunks(fiche!.chunks);
    expect(decoded.result.status).toBe('verified');
    expect(decoded.stats.trust).toBe('self-signed');
    expect(decoded.stats.rawBytes).toBeGreaterThan(0);
    expect(decoded.stats.compressedBytes).toBeGreaterThan(0);
    expect(decoded.stats.collected).toBe(fiche!.chunks.length);
    expect(decoded.stats.total).toBe(fiche!.chunks.length);
  });

  it('reports tampered stats without raw bytes', async () => {
    const fiche = DEMO_FICHES.find((candidate) => candidate.id === 'tampered-dossier');
    expect(fiche).toBeDefined();
    const decoded = await decodeChunks(fiche!.chunks);
    expect(decoded.result.status).toBe('tampered');
    expect(decoded.stats.trust).toBe('tampered');
    expect(decoded.stats.rawBytes).toBe(0);
  });
});
