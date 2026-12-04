/**
 * generate-demo-fiches.ts
 *
 * Generates the five committed demo fiches with real fflate + Ed25519 ops.
 * The demo keypair is public and development-only; it is not a secret.
 *
 * Run: npm run generate-demo
 */

import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  encode,
  type EncodeResult,
  type FicheType,
  type Manifest,
  type PageFormat,
} from '../src/lib/fiche-codec';
import {
  webCryptoOps,
  exportRawPublicKey,
  importKeypairJWK,
  sha256,
} from '../src/lib/crypto-utils';
import { webCompressionOps } from '../src/lib/compression-ops';
import { base45Decode, base45Encode } from '../src/lib/base45';
import { crc16 } from '../src/lib/crc16';

const OPS = { ...webCryptoOps, ...webCompressionOps };

// Development-only demo keypair. Never use this for a real issuer identity.
const DEMO_PRIVATE_JWK = JSON.stringify({
  key_ops: ['sign'],
  ext: true,
  alg: 'Ed25519',
  crv: 'Ed25519',
  d: 'pfeBmdP6chEOLgnOcAP4GsJ8Rab4mets7PL6HogT_dI',
  x: '5dYH5IcFrLiya8NPBakzDCJr3ZBSXpTzBHHOR5eqTcc',
  kty: 'OKP',
});

const DEMO_PUBLIC_JWK = JSON.stringify({
  key_ops: ['verify'],
  ext: true,
  alg: 'Ed25519',
  crv: 'Ed25519',
  x: '5dYH5IcFrLiya8NPBakzDCJr3ZBSXpTzBHHOR5eqTcc',
  kty: 'OKP',
});

type DemoSeed = {
  id: string;
  label: string;
  type: FicheType;
  pages: Array<{ id: string; format: PageFormat; body: string }>;
  tampered?: boolean;
};

const DEMO_SEEDS: DemoSeed[] = [
  {
    id: 'indie-zine',
    label: 'SIGNAL LOST #01',
    type: 'zine',
    pages: [
      {
        id: 'cover',
        format: 'md',
        body: `# SIGNAL LOST
A zine for the last network.

The feed is not a place. It is a current. When it stops, the objects with weight remain.

Issue #01. One card. No server.`,
      },
    ],
  },
  {
    id: 'medical-dossier',
    label: 'FIELD CLINIC / 0x7A',
    type: 'dossier',
    pages: [
      {
        id: 'summary',
        format: 'text',
        body: `FIELD CLINIC — EMERGENCY SUMMARY
PATIENT: 0x7A
BLOOD TYPE: O-
ALLERGIES: PENICILLIN
MEDICATIONS: NONE
NOTES: Stable. Head laceration dressed. No loss of consciousness.
CONTACT: +1 555 0100 (M. VEX)
`,
      },
    ],
  },
  {
    id: 'field-manual',
    label: 'BLACKOUT PROTOCOL',
    type: 'manual',
    pages: [
      {
        id: 'water',
        format: 'md',
        body: `# WATER
Assume tap water is contaminated until told otherwise.
Boil 1 minute at sea level; 3 minutes above 2,000 m.
If boiling is impossible: 2 drops unscented bleach per liter, wait 30 minutes.
Store covered. Label the date.`,
      },
    ],
  },
  {
    id: 'tampered-dossier',
    label: 'TAMPERED DOSSIER',
    type: 'dossier',
    tampered: true,
    // The tampered demo is rechunked from the medical dossier above.
    pages: [],
  },
  {
    id: 'year-archive',
    label: 'THE PUBLIC VAULT #001',
    type: 'archive',
    pages: [
      {
        id: 'README.md',
        format: 'md',
        body: `# THE PUBLIC VAULT #001
Five files. One signed card.

The bytes are here, the signature is here, and the reader works offline.

If you are reading this in 2126, the format is Base45 + CRC16 + Ed25519.`,
      },
    ],
  },
];

function manifestFor(seed: DemoSeed): Manifest {
  return {
    v: 1,
    type: seed.type,
    meta: {
      title: seed.label,
      author: 'TILES DEMO ISSUER',
      created: '2026-12-01T00:00:00.000Z',
    },
    pages: seed.pages,
  };
}

function payloadFromChunks(chunks: string[]): Uint8Array {
  const parsed = chunks
    .map((chunk) => {
      const raw = base45Decode(chunk);
      return { frameIndex: raw[2], body: raw.slice(6) };
    })
    .sort((a, b) => a.frameIndex - b.frameIndex);
  const total = parsed.reduce((sum, c) => sum + c.body.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of parsed) {
    out.set(c.body, offset);
    offset += c.body.length;
  }
  return out;
}

async function rechunk(payload: Uint8Array, chunkBodySize = 850): Promise<string[]> {
  const digest = await sha256(payload);
  const ficheId = (digest[0] << 8) | digest[1];
  const slices: Uint8Array[] = [];
  for (let offset = 0; offset < payload.length; offset += chunkBodySize) {
    slices.push(payload.slice(offset, offset + chunkBodySize));
  }
  return slices.map((slice, i) => {
    const ficheIdHi = (ficheId >> 8) & 0xff;
    const ficheIdLo = ficheId & 0xff;
    const crcInput = new Uint8Array([ficheIdHi, ficheIdLo, i, slices.length, ...slice]);
    const crc = crc16(crcInput);
    const header = new Uint8Array([
      ficheIdHi,
      ficheIdLo,
      i,
      slices.length,
      (crc >> 8) & 0xff,
      crc & 0xff,
    ]);
    const raw = new Uint8Array(6 + slice.length);
    raw.set(header, 0);
    raw.set(slice, 6);
    return base45Encode(raw);
  });
}

async function main(): Promise<void> {
  const keypair = await importKeypairJWK(DEMO_PRIVATE_JWK, DEMO_PUBLIC_JWK);
  const rawPublicKey = await exportRawPublicKey(keypair.publicKey);

  const fiches: Array<{
    id: string;
    label: string;
    type: FicheType;
    chunks: string[];
    issuerPublicKey: string;
    issuerFingerprint: string;
    tampered: boolean;
    sheetPng?: string;
    sheetPdf?: string;
  }> = [];

  let dossierResult: EncodeResult | null = null;

  for (const seed of DEMO_SEEDS) {
    if (seed.tampered) {
      if (!dossierResult) throw new Error('Dossier demo must be generated before tampered dossier');
      const payload = payloadFromChunks(dossierResult.chunks);
      const tampered = new Uint8Array(payload);
      const offset = Math.min(120, tampered.length - 1);
      tampered[offset] ^= 0x01;
      const chunks = await rechunk(tampered);
      fiches.push({
        id: seed.id,
        label: seed.label,
        type: seed.type,
        chunks,
        issuerPublicKey: dossierResult.issuerPublicKey,
        issuerFingerprint: dossierResult.issuerFingerprint!,
        tampered: true,
      });
      continue;
    }

    const result = await encode(manifestFor(seed), keypair.privateKey, rawPublicKey, OPS);
    if (seed.id === 'medical-dossier') dossierResult = result;
    fiches.push({
      id: seed.id,
      label: seed.label,
      type: seed.type,
      chunks: result.chunks,
      issuerPublicKey: result.issuerPublicKey,
      issuerFingerprint: result.issuerFingerprint!,
      tampered: false,
    });
  }

  const literal = fiches
    .map((fiche) => {
      return `  {\n    id: ${JSON.stringify(fiche.id)},\n    label: ${JSON.stringify(fiche.label)},\n    type: ${JSON.stringify(fiche.type)},\n    chunks: ${JSON.stringify(fiche.chunks)},\n    issuerPublicKey: ${JSON.stringify(fiche.issuerPublicKey)},\n    issuerFingerprint: ${JSON.stringify(fiche.issuerFingerprint)},\n    tampered: ${fiche.tampered},\n    sheetPng: ${JSON.stringify(`/demo/${fiche.id}-a6.png`)},\n    sheetPdf: ${JSON.stringify(`/demo/${fiche.id}-a6.pdf`)},\n  },`;
    })
    .join('\n');

  const source = `import type { FicheType } from '@/lib/fiche-codec';

export interface DemoFiche {
  id: string;
  label: string;
  type: FicheType;
  chunks: string[];
  issuerPublicKey: string;
  issuerFingerprint: string;
  tampered: boolean;
  /** Optional pre-rendered sheet path, populated by the demo generator. */
  sheetPng?: string;
  sheetPdf?: string;
}

/**
 * Generated by \`npm run generate-demo\`. Do not edit by hand.
 * The demo keypair is public and development-only.
 */
export const DEMO_FICHES: DemoFiche[] = [
${literal}
];

export function getDemoFiche(id: string): DemoFiche | undefined {
  return DEMO_FICHES.find((fiche) => fiche.id === id);
}
`;

  await writeFile(join(process.cwd(), 'src', 'data', 'demo-fiches.ts'), source);
  console.log(`Wrote ${fiches.length} demo fiches to src/data/demo-fiches.ts`);
  for (const fiche of fiches) {
    console.log(`  ${fiche.id}: ${fiche.chunks.length} frames ${fiche.tampered ? '[TAMPERED]' : ''}`);
  }
}

void main();
