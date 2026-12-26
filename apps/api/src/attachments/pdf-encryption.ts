import { Buffer } from "node:buffer";
import { createCipheriv, createDecipheriv, createHash } from "node:crypto";

/**
 * Most locked PDFs only limit printing or copying and open without a password. These are
 * the steps every viewer takes to open one (ISO 32000-2, 7.6), so that the scan can read
 * the object streams in it.
 */
export interface PdfEncryption {
  /** The algorithm (`V`) and the revision of the key steps (`R`). */
  version: number;
  revision: number;
  /** The key length in bits, for the versions that leave it open. */
  keyBits: number;
  /** How streams are encrypted, from version 4 on. */
  method: "RC4" | "AES" | "none";
  ownerKey: Buffer;
  userKey: Buffer;
  /** The file key, itself encrypted. Version 5 only. */
  sealedFileKey: Buffer;
  permissions: number;
  isMetadataEncrypted: boolean;
  fileId: Buffer;
}

export type StreamDecrypter = (data: Uint8Array, objectId: number, generation: number) => Uint8Array;

/** Printed in the format: the fixed bytes a file's key starts from. MD5 is its choice too. */
const KEY_PADDING = Buffer.from(
  "28bf4e5e4e758a4164004e56fffa01082e2e00b6d0683e802f0ca9fe6453697a",
  "hex",
);
const NO_IV = Buffer.alloc(16);

function md5(...parts: Uint8Array[]): Buffer {
  return createHash("md5").update(Buffer.concat(parts)).digest();
}

function rc4(key: Uint8Array, data: Uint8Array): Uint8Array {
  const state = Uint8Array.from({ length: 256 }, (_, index) => index);
  for (let i = 0, j = 0; i < 256; i++) {
    j = (j + state[i] + key[i % key.length]) & 0xFF;
    const swapped = state[i];
    state[i] = state[j];
    state[j] = swapped;
  }
  const result = new Uint8Array(data.length);
  for (let at = 0, i = 0, j = 0; at < data.length; at++) {
    i = (i + 1) & 0xFF;
    const swapped = state[i];
    j = (j + swapped) & 0xFF;
    state[i] = state[j];
    state[j] = swapped;
    result[at] = data[at] ^ state[(state[i] + swapped) & 0xFF];
  }
  return result;
}

/** The first 16 bytes are the IV. Bytes after the last whole block are not part of the data. */
function aesStream(key: Uint8Array, data: Uint8Array): Uint8Array {
  const end = data.length - (data.length % 16);
  const decipher = createDecipheriv(`aes-${key.length * 8}-cbc`, key, data.subarray(0, 16));
  decipher.setAutoPadding(false);
  return Buffer.concat([decipher.update(data.subarray(16, end)), decipher.final()]);
}

/** The hash of revision 6, for an empty password. */
function strongHash(salt: Uint8Array): Buffer {
  let hash = createHash("sha256").update(salt).digest();
  for (let round = 1; ; round++) {
    const cipher = createCipheriv("aes-128-cbc", hash.subarray(0, 16), hash.subarray(16, 32));
    cipher.setAutoPadding(false);
    const block = cipher.update(Buffer.alloc(hash.length * 64, hash));
    let sum = 0;
    for (const byte of block.subarray(0, 16)) sum += byte;
    hash = createHash(["sha256", "sha384", "sha512"][sum % 3]).update(block).digest();
    if (round >= 64 && block[block.length - 1] <= round - 32) return hash.subarray(0, 32);
  }
}

function fileKey(encryption: PdfEncryption): Buffer {
  const { version, revision } = encryption;
  if (version === 5) {
    const salt = encryption.userKey.subarray(40, 48);
    const key = revision === 5 ? createHash("sha256").update(salt).digest() : strongHash(salt);
    const decipher = createDecipheriv("aes-256-cbc", key, NO_IV);
    decipher.setAutoPadding(false);
    return decipher.update(encryption.sealedFileKey.subarray(0, 32));
  }

  const permissions = Buffer.alloc(4);
  permissions.writeUInt32LE(encryption.permissions >>> 0);
  const length = version === 1 ? 5 : (version === 4 ? 16 : Math.min(Math.max(encryption.keyBits / 8, 5), 16));
  let key = md5(
    KEY_PADDING,
    encryption.ownerKey.subarray(0, 32),
    permissions,
    encryption.fileId,
    Buffer.alloc(revision >= 4 && !encryption.isMetadataEncrypted ? 4 : 0, 0xFF),
  ).subarray(0, length);
  if (revision >= 3) for (let i = 0; i < 50; i++) key = md5(key).subarray(0, length);
  return key;
}

/**
 * Opens streams with an empty password. A file that needs a real one gives a wrong key,
 * and its streams come out unreadable.
 */
export function openWithoutPassword(encryption: PdfEncryption): StreamDecrypter {
  const { version, method } = encryption;
  if (method === "none") return (data) => data;
  const key = fileKey(encryption);
  if (version === 5) return (data) => aesStream(key, data);

  return (data, objectId, generation) => {
    const object = Buffer.alloc(5);
    object.writeUIntLE(objectId, 0, 3);
    object.writeUInt16LE(generation, 3);
    const objectKey = md5(key, object, Buffer.from(method === "AES" ? "sAlT" : ""))
      .subarray(0, Math.min(key.length + 5, 16));
    return method === "AES" ? aesStream(objectKey, data) : rc4(objectKey, data);
  };
}
