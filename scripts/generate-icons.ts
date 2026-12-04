/**
 * Generate the PWA icons from the TILES one-letter mark.
 * Run with `npm run generate-icons`.
 */

import { createCanvas } from '@napi-rs/canvas';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const OUT = join(process.cwd(), 'public', 'icons');

function draw(size: number): Buffer {
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#111111';
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = '#ECECEA';
  ctx.font = `600 ${Math.round(size * 0.72)}px "Helvetica Neue", Helvetica, Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('T', size / 2, size * 0.53);

  return canvas.toBuffer('image/png');
}

async function main(): Promise<void> {
  await mkdir(OUT, { recursive: true });
  await writeFile(join(OUT, 'icon-192.png'), draw(192));
  await writeFile(join(OUT, 'icon-512.png'), draw(512));
  console.log('Wrote public/icons/icon-192.png and icon-512.png');
}

void main();
