import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH_BYTES = 12;
const AUTH_TAG_LENGTH_BYTES = 16;
const KEY_LENGTH_BYTES = 32;

export interface CredentialsCipher {
  encrypt(payload: Record<string, string>): string;
  decrypt(payload: string): Record<string, string>;
}

/**
 * AES-256-GCM cipher used to encrypt Integration credentials before they are
 * written to Firestore ("credentials (encrypted)" per Architecture_Design.excalidraw).
 * Encryption/decryption is purely an infrastructure storage concern — domain and
 * use-case code always work with plaintext IntegrationCredentials.
 */
export class AesGcmCredentialsCipher implements CredentialsCipher {
  private readonly key: Buffer;

  public constructor(base64Key: string) {
    const key = Buffer.from(base64Key, "base64");

    if (key.length !== KEY_LENGTH_BYTES) {
      throw new Error("INTEGRATION_CREDENTIALS_ENCRYPTION_KEY must be a base64-encoded 32-byte key.");
    }

    this.key = key;
  }

  public encrypt(payload: Record<string, string>): string {
    const iv = randomBytes(IV_LENGTH_BYTES);
    const cipher = createCipheriv(ALGORITHM, this.key, iv);
    const plaintext = Buffer.from(JSON.stringify(payload), "utf8");
    const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const authTag = cipher.getAuthTag();

    return Buffer.concat([iv, authTag, encrypted]).toString("base64");
  }

  public decrypt(payload: string): Record<string, string> {
    const raw = Buffer.from(payload, "base64");
    const iv = raw.subarray(0, IV_LENGTH_BYTES);
    const authTag = raw.subarray(IV_LENGTH_BYTES, IV_LENGTH_BYTES + AUTH_TAG_LENGTH_BYTES);
    const encrypted = raw.subarray(IV_LENGTH_BYTES + AUTH_TAG_LENGTH_BYTES);

    const decipher = createDecipheriv(ALGORITHM, this.key, iv);
    decipher.setAuthTag(authTag);

    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);

    return JSON.parse(decrypted.toString("utf8")) as Record<string, string>;
  }
}
