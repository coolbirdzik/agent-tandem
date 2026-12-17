import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { open, lstat, unlink } from 'node:fs/promises';
import { Transform, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip, createGzip, gunzipSync, gzipSync } from 'node:zlib';

/** 8-byte envelope prefix for transparently gzip-compressed blobs. Verified against the plain SHA-256 hash on read. */
export const BLOB_GZIP_MAGIC = Buffer.from([0x41, 0x47, 0x54, 0x42, 0x5a, 0x00, 0x01, 0x00]); // "AGTBZ\0\x01\0"
const COMPRESS_MIN_BYTES = 256;
const COMPRESS_MAX_RATIO = 0.9;

export function hasGzipMagic(bytes: Uint8Array): boolean {
  if (bytes.byteLength < BLOB_GZIP_MAGIC.length) return false;
  for (let i = 0; i < BLOB_GZIP_MAGIC.length; i++) if (bytes[i] !== BLOB_GZIP_MAGIC[i]) return false;
  return true;
}

/** Compress `bytes` with gzip when it saves at least 10% (and is >= 256 B); otherwise return raw bytes. */
export function encodeBlobBytes(bytes: Uint8Array): Buffer {
  const raw = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (raw.length < COMPRESS_MIN_BYTES) return raw;
  const compressed = gzipSync(raw, { level: 6 });
  if (compressed.length + BLOB_GZIP_MAGIC.length < raw.length * COMPRESS_MAX_RATIO) {
    return Buffer.concat([BLOB_GZIP_MAGIC, compressed]);
  }
  return raw;
}

/** Decode and verify a stored blob buffer (either compressed envelope or raw bytes) against `expectedHash`. */
export function decodeBlobBytes(raw: Buffer, expectedHash: string): Buffer {
  if (hasGzipMagic(raw)) {
    try {
      const plain = gunzipSync(raw.subarray(BLOB_GZIP_MAGIC.length));
      if (createHash('sha256').update(plain).digest('hex') === expectedHash) return plain;
    } catch { /* Fall through to raw verification in case a raw file starts with the magic bytes. */ }
  }
  if (createHash('sha256').update(raw).digest('hex') === expectedHash) return raw;
  throw new Error('Snapshot blob is corrupt.');
}

/** Hash/copy bytes with bounded memory, and reject a source changed during reading. */
export async function streamFile(file: string, options: {
  target?: string; signal?: AbortSignal; chunk?: (bytes: Buffer) => void; expectedHash?: string;
} = {}): Promise<{ hash: string; size: number }> {
  options.signal?.throwIfAborted();
  const handle = await open(file, 'r');
  try {
    const before = await handle.stat();
    if (!before.isFile()) throw new Error('Snapshot source is not a file.');
    const digest = createHash('sha256'); let size = 0;
    const transform = new Transform({ transform(chunk: Buffer, _encoding, callback) {
      try { digest.update(chunk); size += chunk.length; options.chunk?.(chunk); callback(null, chunk); }
      catch (error) { callback(error as Error); }
    } });
    await pipeline(handle.createReadStream({ autoClose: false }), transform,
      options.target ? createWriteStream(options.target, { flags: 'wx' }) : new Writable({ write(_chunk, _encoding, callback) { callback(); } }),
      { signal: options.signal });
    const hash = digest.digest('hex');
    if (options.expectedHash && hash !== options.expectedHash) throw new Error('Snapshot blob is corrupt.');
    const [after, current] = await Promise.all([handle.stat(), lstat(file)]);
    // Blob publication/removing a temporary hardlink changes ctime. For immutable
    // blobs the expected content hash verifies bytes even during concurrent reuse.
    if (size !== before.size || after.size !== before.size || after.mtimeMs !== before.mtimeMs || (!options.expectedHash && after.ctimeMs !== before.ctimeMs)
      || current.isSymbolicLink() || current.dev !== before.dev || current.ino !== before.ino) {
      throw new Error(`File changed while preparing review: ${file}`);
    }
    return { hash, size };
  } finally { await handle.close(); }
}

/** Stream `source` into `target` using gzip compression when it saves >= 10%, returning the plain SHA-256 and size. */
export async function streamWriteBlob(source: string, target: string, signal?: AbortSignal): Promise<{ hash: string; size: number }> {
  signal?.throwIfAborted();
  const handle = await open(source, 'r');
  let beforeSize = 0, beforeMtime = 0, beforeCtime = 0, beforeDev = 0, beforeIno = 0;
  try {
    const before = await handle.stat();
    if (!before.isFile()) throw new Error('Snapshot source is not a file.');
    beforeSize = before.size; beforeMtime = before.mtimeMs; beforeCtime = before.ctimeMs; beforeDev = before.dev; beforeIno = before.ino;
    if (before.size < COMPRESS_MIN_BYTES) {
      await handle.close();
      return streamFile(source, { target, signal });
    }
    const digest = createHash('sha256'); let size = 0;
    const measure = new Transform({ transform(chunk: Buffer, _encoding, callback) {
      try { digest.update(chunk); size += chunk.length; callback(null, chunk); }
      catch (error) { callback(error as Error); }
    } });
    const out = createWriteStream(target, { flags: 'wx' });
    out.write(BLOB_GZIP_MAGIC);
    await pipeline(handle.createReadStream({ autoClose: false }), measure, createGzip({ level: 6 }), out, { signal });
    const hash = digest.digest('hex');
    const [after, current] = await Promise.all([handle.stat(), lstat(source)]);
    if (size !== beforeSize || after.size !== beforeSize || after.mtimeMs !== beforeMtime || after.ctimeMs !== beforeCtime
      || current.isSymbolicLink() || current.dev !== beforeDev || current.ino !== beforeIno) {
      throw new Error(`File changed while preparing review: ${source}`);
    }
    const written = (await lstat(target)).size;
    if (written >= beforeSize * COMPRESS_MAX_RATIO) {
      await unlink(target).catch(() => undefined);
      return streamFile(source, { target, signal });
    }
    return { hash, size };
  } finally { await handle.close().catch(() => undefined); }
}

/** Stream a stored blob (compressed envelope or raw) while verifying its plain SHA-256 hash. */
export async function streamBlob(file: string, expectedHash: string, options: {
  target?: string; signal?: AbortSignal; chunk?: (bytes: Buffer) => void;
} = {}): Promise<{ hash: string; size: number }> {
  options.signal?.throwIfAborted();
  const handle = await open(file, 'r');
  let isCompressed = false;
  try {
    const before = await handle.stat();
    if (!before.isFile()) throw new Error('Snapshot source is not a file.');
    if (before.size >= BLOB_GZIP_MAGIC.length) {
      const header = Buffer.alloc(BLOB_GZIP_MAGIC.length);
      const { bytesRead } = await handle.read(header, 0, BLOB_GZIP_MAGIC.length, 0);
      isCompressed = bytesRead === BLOB_GZIP_MAGIC.length && hasGzipMagic(header);
    }
    if (isCompressed) {
      try {
        const digest = createHash('sha256'); let size = 0;
        const verify = new Transform({ transform(chunk: Buffer, _encoding, callback) {
          try { digest.update(chunk); size += chunk.length; options.chunk?.(chunk); callback(null, chunk); }
          catch (error) { callback(error as Error); }
        } });
        await pipeline(
          handle.createReadStream({ autoClose: false, start: BLOB_GZIP_MAGIC.length }),
          createGunzip(),
          verify,
          options.target ? createWriteStream(options.target, { flags: 'wx' }) : new Writable({ write(_chunk, _encoding, callback) { callback(); } }),
          { signal: options.signal },
        );
        const hash = digest.digest('hex');
        if (hash === expectedHash) return { hash, size };
      } catch {
        // Fall through to raw verification in case a raw file starts with the magic bytes.
      }
      if (options.target) await unlink(options.target).catch(() => undefined);
    }
  } finally { await handle.close().catch(() => undefined); }
  return streamFile(file, { ...options, expectedHash });
}
