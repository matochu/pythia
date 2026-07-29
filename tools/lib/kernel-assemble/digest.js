/**
 * Provenance digests and size estimate (assemble-reader Step 4).
 */

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

export const RESOLVER_VERSION = '1.0.0';
export const HASH_ALGORITHM = 'sha256';
export const CONTENT_ENCODING = 'utf8';

/** Deterministic token estimate: ceil(utf8_byte_length / 4). Named method, not a model-specific count. */
export const TOKEN_ESTIMATE_METHOD = 'utf8_bytes_div_4';

/**
 * @param {string} content
 */
export function normalizeContent(content) {
  return content.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

/**
 * @param {string} text
 */
export function sha256Hex(text) {
  return createHash(HASH_ALGORITHM).update(text, CONTENT_ENCODING).digest('hex');
}

/**
 * Snapshot capability id for a dynamic input (P13).
 * Binds canonical source + source digest + selection so a stale manifest id
 * cannot fetch changed content.
 * @param {string} source
 * @param {string} digest
 * @param {string} [selection]
 */
export function snapshotInputId(source, digest, selection = 'whole-file') {
  return `inp_${sha256Hex(`${source}\0${digest}\0${selection}`).slice(0, 16)}`;
}

/**
 * @param {Array<{ rel: string, abs?: string, content?: string }>} files
 * @param {(abs: string) => string} [read]
 */
export function computeClosureDigest(files, read = (abs) => readFileSync(abs, 'utf8')) {
  const parts = [
    `resolverVersion=${RESOLVER_VERSION}`,
    `encoding=${CONTENT_ENCODING}`,
    `hash=${HASH_ALGORITHM}`,
  ];
  for (const f of files) {
    const body = normalizeContent(f.content ?? read(f.abs));
    parts.push(`${f.rel}\n${sha256Hex(body)}`);
  }
  return `${HASH_ALGORITHM}:${sha256Hex(parts.join('\n'))}`;
}

/**
 * @param {Array<{ source: string, digest: string }>} items
 */
export function computePacketDigest(items) {
  const parts = [
    `resolverVersion=${RESOLVER_VERSION}`,
    `encoding=${CONTENT_ENCODING}`,
    `hash=${HASH_ALGORITHM}`,
  ];
  for (const item of items) {
    parts.push(`${item.source}\n${item.digest}`);
  }
  return `${HASH_ALGORITHM}:${sha256Hex(parts.join('\n'))}`;
}

/**
 * @param {Array<{ abs?: string, content?: string, rel?: string }>} files
 * @param {(abs: string) => string} [read]
 */
export function estimateTokens(files, read = (abs) => readFileSync(abs, 'utf8')) {
  let bytes = 0;
  for (const f of files) {
    const body = normalizeContent(f.content ?? read(f.abs));
    bytes += Buffer.byteLength(body, CONTENT_ENCODING);
  }
  return {
    method: TOKEN_ESTIMATE_METHOD,
    value: Math.ceil(bytes / 4),
    fileCount: files.length,
    utf8Bytes: bytes,
  };
}

/**
 * @param {string} content
 */
export function contentDigest(content) {
  return `${HASH_ALGORITHM}:${sha256Hex(normalizeContent(content))}`;
}
