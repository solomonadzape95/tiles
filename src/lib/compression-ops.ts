/**
 * compression-ops.ts — fflate Deflate wrappers for the TILES codec.
 *
 * The codec is pure; browser/UI callers pass these wrappers in as `ops`.
 */

import { deflateSync, inflateSync } from 'fflate';

export const webCompressionOps = {
  compress(data: Uint8Array): Uint8Array {
    return deflateSync(data);
  },
  decompress(data: Uint8Array): Uint8Array {
    return inflateSync(data);
  },
};
