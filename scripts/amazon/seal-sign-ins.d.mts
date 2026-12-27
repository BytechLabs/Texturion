export function sealPassword(secret: string, hash: string): string;
export function sealAuthenticator(secret: string, base32: string): string;
export function keyRecoveryCode(secret: string, sha256: string): string;
