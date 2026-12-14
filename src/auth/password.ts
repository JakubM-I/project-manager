import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

/**
 * Password storage rules for the single local owner.
 *
 * The parameters are fixed by the task contract and recorded with every account
 * row, so verification always uses the parameters the password was hashed with
 * instead of assuming the current defaults.
 */
export const PASSWORD_ALGORITHM = 'scrypt' as const;

export const PASSWORD_LIMITS = {
  /** Minimum length measured in Unicode code points. */
  minCharacters: 12,
  /** Maximum length measured in UTF-8 bytes. */
  maxBytes: 256,
} as const;

export const SCRYPT_PARAMS = {
  N: 32768,
  r: 8,
  p: 3,
  keyLength: 32,
  maxmem: 64 * 1024 * 1024,
} as const;

/** Random salt length. The schema additionally rejects anything below 16 bytes. */
export const SALT_BYTES = 16;

export interface ScryptParameters {
  readonly N: number;
  readonly r: number;
  readonly p: number;
  readonly keyLength: number;
}

export interface StoredPassword {
  readonly algorithm: typeof PASSWORD_ALGORITHM;
  readonly parameters: ScryptParameters;
  readonly salt: Buffer;
  readonly hash: Buffer;
}

export type PasswordProblem = 'missing' | 'too-few-characters' | 'too-many-bytes';

/**
 * Checks one password against the agreed length rules.
 *
 * The password is never trimmed or normalized: the exact characters read from
 * standard input are the characters that are hashed and later verified.
 */
export function inspectPassword(password: string): PasswordProblem | undefined {
  const characters = [...password].length;
  if (characters === 0) {
    return 'missing';
  }
  if (characters < PASSWORD_LIMITS.minCharacters) {
    return 'too-few-characters';
  }
  if (Buffer.byteLength(password, 'utf8') > PASSWORD_LIMITS.maxBytes) {
    return 'too-many-bytes';
  }
  return undefined;
}

/** Human-readable description of a password problem, without the password. */
export function describePasswordProblem(problem: PasswordProblem): string {
  switch (problem) {
    case 'missing':
      return 'no password was provided on standard input';
    case 'too-few-characters':
      return `the password must contain at least ${PASSWORD_LIMITS.minCharacters} characters`;
    case 'too-many-bytes':
      return `the password must not exceed ${PASSWORD_LIMITS.maxBytes} UTF-8 bytes`;
  }
}

/**
 * Memory bound for a derived key.
 *
 * The stored parameters are authoritative, so the bound is derived from them and
 * never below the configured 64 MiB floor. This keeps verification of an account
 * created with these parameters from failing on the bound itself.
 */
function maxmemFor(parameters: ScryptParameters): number {
  const required = 128 * parameters.N * parameters.r * 2;
  return Math.max(SCRYPT_PARAMS.maxmem, required);
}

function deriveKey(
  password: string,
  salt: Buffer,
  parameters: ScryptParameters,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(
      password,
      salt,
      parameters.keyLength,
      {
        N: parameters.N,
        r: parameters.r,
        p: parameters.p,
        maxmem: maxmemFor(parameters),
      },
      (error, derivedKey) => {
        if (error !== null) {
          reject(error);
          return;
        }
        resolve(derivedKey);
      },
    );
  });
}

/** Hashes one password with a fresh random salt and the agreed parameters. */
export async function hashPassword(password: string): Promise<StoredPassword> {
  const salt = randomBytes(SALT_BYTES);
  const parameters: ScryptParameters = {
    N: SCRYPT_PARAMS.N,
    r: SCRYPT_PARAMS.r,
    p: SCRYPT_PARAMS.p,
    keyLength: SCRYPT_PARAMS.keyLength,
  };
  const hash = await deriveKey(password, salt, parameters);
  return { algorithm: PASSWORD_ALGORITHM, parameters, salt, hash };
}

/** Compares two derived keys without leaking their contents through timing. */
function keysEqual(left: Buffer, right: Buffer): boolean {
  if (left.length !== right.length) {
    return false;
  }
  return timingSafeEqual(left, right);
}

/**
 * Verifies one login attempt against a stored record.
 *
 * A record whose salt or hash length does not match its own parameters is
 * treated as a mismatch rather than as a reason to fail differently.
 */
export async function verifyPassword(
  password: string,
  stored: StoredPassword,
): Promise<boolean> {
  if (stored.salt.length < 16 || stored.hash.length !== stored.parameters.keyLength) {
    return false;
  }
  const derived = await deriveKey(password, stored.salt, stored.parameters);
  return keysEqual(derived, stored.hash);
}

let missingAccountRecord: StoredPassword | undefined;

/**
 * Performs one real key derivation when no account exists.
 *
 * The public answer for a missing account and a wrong password is identical; this
 * keeps the work behind it comparable as well, so response timing does not tell
 * an attacker whether an account has been created yet.
 */
export async function spendMissingAccountWork(password: string): Promise<void> {
  missingAccountRecord ??= {
    algorithm: PASSWORD_ALGORITHM,
    parameters: {
      N: SCRYPT_PARAMS.N,
      r: SCRYPT_PARAMS.r,
      p: SCRYPT_PARAMS.p,
      keyLength: SCRYPT_PARAMS.keyLength,
    },
    salt: randomBytes(SALT_BYTES),
    hash: randomBytes(SCRYPT_PARAMS.keyLength),
  };
  await verifyPassword(password, missingAccountRecord);
}
