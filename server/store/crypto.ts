import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { getAppDataDir } from './appData';

const PREFIX = 'enc:v1:';
const ALGO = 'aes-256-gcm';

let cachedKey: Buffer | null = null;

function getSecretKey(): Buffer {
  if (cachedKey) return cachedKey;
  const keyFile = path.join(getAppDataDir(), 'secret.key');
  if (fs.existsSync(keyFile)) {
    const raw = fs.readFileSync(keyFile, 'utf8').trim();
    const buf = Buffer.from(raw, 'hex');
    if (buf.length === 32) {
      cachedKey = buf;
      return cachedKey;
    }
  }
  const key = crypto.randomBytes(32);
  fs.writeFileSync(keyFile, key.toString('hex'), { mode: 0o600 });
  cachedKey = key;
  return key;
}

export function encryptSecret(plainText?: string): string | undefined {
  if (!plainText) return plainText;
  if (plainText.startsWith(PREFIX)) return plainText;

  const key = getSecretKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGO, key, iv);
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(cipherText?: string): string | undefined {
  if (!cipherText) return cipherText;
  if (!cipherText.startsWith(PREFIX)) return cipherText;

  try {
    const payload = cipherText.slice(PREFIX.length);
    const [ivHex, tagHex, dataHex] = payload.split(':');
    if (!ivHex || !tagHex || !dataHex) return '';
    const key = getSecretKey();
    const decipher = crypto.createDecipheriv(ALGO, key, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return '';
  }
}

export function resetKeyCacheForTests(): void {
  cachedKey = null;
}
