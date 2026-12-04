/**
 * demo-fiches.test.ts — verifies the committed demo data against the real codec.
 */

import { describe, expect, it } from 'vitest';
import { DEMO_FICHES } from '@/data/demo-fiches';
import { decode } from '../fiche-codec';
import { webCryptoOps } from '../crypto-utils';
import { webCompressionOps } from '../compression-ops';

const ops = { ...webCryptoOps, ...webCompressionOps };

describe('committed demo fiches', () => {
  it('contains the five expected demos', () => {
    expect(DEMO_FICHES.map((f) => f.id)).toEqual([
      'indie-zine',
      'medical-dossier',
      'field-manual',
      'tampered-dossier',
      'year-archive',
    ]);
  });

  for (const fiche of DEMO_FICHES.filter((f) => !f.tampered)) {
    it(`decodes ${fiche.id} as verified`, async () => {
      const decoded = await decode(fiche.chunks, ops);
      expect(decoded.status).toBe('verified');
      if (decoded.status === 'verified') {
        expect(decoded.manifest.type).toBe(fiche.type);
        expect(decoded.manifest.meta.title).toBe(fiche.label);
        expect(decoded.issuerFingerprint).toBe(fiche.issuerFingerprint);
      }
    });
  }

  it('decodes the tampered dossier as tampered with no manifest', async () => {
    const fiche = DEMO_FICHES.find((f) => f.id === 'tampered-dossier');
    expect(fiche).toBeDefined();
    const decoded = await decode(fiche!.chunks, ops);
    expect(decoded.status).toBe('tampered');
    expect((decoded as unknown as { manifest?: unknown }).manifest).toBeUndefined();
  });
});
