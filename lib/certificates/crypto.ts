/**
 * Cryptographic Infrastructure for Open Badges 3.0
 * Handles key generation, signing, and verification using Ed25519
 */

import { ed25519 } from '@noble/curves/ed25519.js';
import { bytesToHex, hexToBytes } from '@noble/curves/utils.js';
import crypto from 'crypto';

// =====================================================
// Types
// =====================================================

export interface KeyPair {
    publicKey: string;  // Hex-encoded
    privateKey: string; // Hex-encoded
    publicKeyMultibase: string;
    publicKeyJwk: JsonWebKey;
}

export interface SignatureProof {
    type: string;
    cryptosuite?: string;
    created: string;
    verificationMethod: string;
    proofPurpose: string;
    proofValue: string;
}

export interface JsonWebKey {
    kty: string;
    crv: string;
    x: string;
}

export interface SignCredentialOptions {
    suite?: 'DataIntegrityProof' | 'Ed25519Signature2020';
    cryptosuite?: 'eddsa-rdfc-2022' | 'eddsa-jcs-2022';
}

// =====================================================
// Key Generation
// =====================================================

/**
 * Generate Ed25519 key pair for signing Open Badges credentials
 */
export function generateIssuerKeyPair(): KeyPair {
    // Generate random private key
    const privateKeyBytes = ed25519.utils.randomSecretKey();

    // Derive public key
    const publicKeyBytes = ed25519.getPublicKey(privateKeyBytes);

    // Convert to hex
    const privateKey = bytesToHex(privateKeyBytes);
    const publicKey = bytesToHex(publicKeyBytes);

    // Generate multibase encoding (base58btc)
    const publicKeyMultibase = 'z' + base58Encode(publicKeyBytes);

    // Generate JWK format
    const publicKeyJwk: JsonWebKey = {
        kty: 'OKP',
        crv: 'Ed25519',
        x: Buffer.from(publicKeyBytes).toString('base64url'),
    };

    return {
        publicKey,
        privateKey,
        publicKeyMultibase,
        publicKeyJwk,
    };
}

// =====================================================
// Signing
// =====================================================

/**
 * Sign a credential with Ed25519 private key.
 * By default produces standard W3C DataIntegrityProof with cryptosuite 'eddsa-rdfc-2022'.
 * Also supports legacy 'Ed25519Signature2020'.
 */
export function signCredential(
    credential: object,
    privateKeyHex: string,
    verificationMethod: string,
    options?: SignCredentialOptions
): SignatureProof {
    const suite = options?.suite ?? 'DataIntegrityProof';
    const cryptosuite = options?.cryptosuite ?? 'eddsa-rdfc-2022';
    const created = new Date().toISOString();
    const privateKeyBytes = hexToBytes(privateKeyHex);

    // Canonicalize document without proof
    const canonicalDoc = canonicalize(credential);
    const docHash = crypto.createHash('sha256').update(canonicalDoc).digest();

    if (suite === 'DataIntegrityProof') {
        const proofConfig = {
            '@context': 'https://w3id.org/security/data-integrity/v1',
            type: 'DataIntegrityProof',
            cryptosuite,
            created,
            verificationMethod,
            proofPurpose: 'assertionMethod',
        };
        const proofConfigHash = crypto.createHash('sha256').update(canonicalize(proofConfig)).digest();
        const combinedDigest = crypto.createHash('sha256').update(Buffer.concat([proofConfigHash, docHash])).digest();

        const signatureBytes = ed25519.sign(combinedDigest, privateKeyBytes);
        const proofValue = 'z' + base58Encode(signatureBytes);

        return {
            type: 'DataIntegrityProof',
            cryptosuite,
            created,
            verificationMethod,
            proofPurpose: 'assertionMethod',
            proofValue,
        };
    }

    // Historical Ed25519Signature2020
    const signatureBytes = ed25519.sign(docHash, privateKeyBytes);
    const proofValue = 'z' + base58Encode(signatureBytes);

    return {
        type: 'Ed25519Signature2020',
        created,
        verificationMethod,
        proofPurpose: 'assertionMethod',
        proofValue,
    };
}

/**
 * Add cryptographic proof to credential
 */
export function addProofToCredential<T extends object>(
    credential: T,
    privateKeyHex: string,
    verificationMethod: string,
    options?: SignCredentialOptions
): T & { proof: SignatureProof } {
    const proof = signCredential(credential, privateKeyHex, verificationMethod, options);

    return {
        ...credential,
        proof,
    };
}

// =====================================================
// Verification
// =====================================================

/**
 * Verify Ed25519 signature on a credential.
 * Supports both modern W3C DataIntegrityProof (eddsa-rdfc-2022, eddsa-jcs-2022)
 * and historical Ed25519Signature2020.
 */
export function verifyCredential(
    credential: object,
    publicKeyHex: string
): boolean {
    try {
        const { proof, ...credentialWithoutProof } = credential as {
            proof?: SignatureProof;
            [key: string]: unknown;
        };

        if (!proof || !proof.type || !proof.proofValue || !proof.verificationMethod) {
            return false;
        }

        const canonicalDoc = canonicalize(credentialWithoutProof);
        const docHash = crypto.createHash('sha256').update(canonicalDoc).digest();
        const signatureBytes = base58Decode(proof.proofValue.slice(1)); // Remove 'z' prefix
        const publicKeyBytes = hexToBytes(publicKeyHex);

        if (proof.type === 'DataIntegrityProof') {
            const cryptosuite = proof.cryptosuite || 'eddsa-rdfc-2022';
            if (cryptosuite !== 'eddsa-rdfc-2022' && cryptosuite !== 'eddsa-jcs-2022') {
                return false;
            }

            const proofConfig = {
                '@context': 'https://w3id.org/security/data-integrity/v1',
                type: 'DataIntegrityProof',
                cryptosuite,
                created: proof.created,
                verificationMethod: proof.verificationMethod,
                proofPurpose: proof.proofPurpose,
            };
            const proofConfigHash = crypto.createHash('sha256').update(canonicalize(proofConfig)).digest();
            const combinedDigest = crypto.createHash('sha256').update(Buffer.concat([proofConfigHash, docHash])).digest();

            return ed25519.verify(signatureBytes, combinedDigest, publicKeyBytes);
        }

        if (proof.type === 'Ed25519Signature2020') {
            return ed25519.verify(signatureBytes, docHash, publicKeyBytes);
        }

        return false;
    } catch (error) {
        console.error('Verification error:', error);
        return false;
    }
}

// =====================================================
// Encryption (for storing private keys)
// =====================================================

/**
 * Encrypt private key using AES-256-GCM
 */
export function encryptPrivateKey(
    privateKeyHex: string,
    encryptionKey: string
): string {
    const algorithm = 'aes-256-gcm';
    const iv = crypto.randomBytes(16);
    const key = crypto.createHash('sha256').update(encryptionKey).digest();

    const cipher = crypto.createCipheriv(algorithm, key, iv);

    let encrypted = cipher.update(privateKeyHex, 'utf8', 'hex');
    encrypted += cipher.final('hex');

    const authTag = cipher.getAuthTag();

    // Return: iv:authTag:encrypted
    return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted}`;
}

/**
 * Decrypt private key using AES-256-GCM
 */
export function decryptPrivateKey(
    encryptedData: string,
    encryptionKey: string
): string {
    const algorithm = 'aes-256-gcm';
    const [ivHex, authTagHex, encrypted] = encryptedData.split(':');

    const iv = Buffer.from(ivHex, 'hex');
    const authTag = Buffer.from(authTagHex, 'hex');
    const key = crypto.createHash('sha256').update(encryptionKey).digest();

    const decipher = crypto.createDecipheriv(algorithm, key, iv);
    decipher.setAuthTag(authTag);

    let decrypted = decipher.update(encrypted, 'hex', 'utf8');
    decrypted += decipher.final('utf8');

    return decrypted;
}

// =====================================================
// Utility Functions
// =====================================================

/**
 * Canonicalize JSON (RFC 8785)
 * Sorts keys and removes whitespace
 */
function canonicalize(obj: unknown): string {
    if (obj === null) return 'null';
    if (typeof obj !== 'object') return JSON.stringify(obj);
    if (Array.isArray(obj)) {
        return '[' + obj.map(canonicalize).join(',') + ']';
    }

    const rec = obj as Record<string, unknown>;
    const keys = Object.keys(rec).sort();
    const pairs = keys.map(key => `"${key}":${canonicalize(rec[key])}`);
    return '{' + pairs.join(',') + '}';
}

/**
 * Base58 encoding (Bitcoin alphabet)
 */
const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

function base58Encode(bytes: Uint8Array): string {
    let num = BigInt('0x' + bytesToHex(bytes));
    let result = '';

    const ZERO = BigInt(0);
    const FIFTY_EIGHT = BigInt(58);
    while (num > ZERO) {
        const remainder = Number(num % FIFTY_EIGHT);
        result = BASE58_ALPHABET[remainder] + result;
        num = num / FIFTY_EIGHT;
    }

    // Add leading '1's for leading zero bytes
    for (let i = 0; i < bytes.length && bytes[i] === 0; i++) {
        result = '1' + result;
    }

    return result;
}

function base58Decode(str: string): Uint8Array {
    const FIFTY_EIGHT = BigInt(58);
    let num = BigInt(0);

    for (let i = 0; i < str.length; i++) {
        const char = str[i];
        const value = BASE58_ALPHABET.indexOf(char);
        if (value === -1) {
            throw new Error(`Invalid base58 character: ${char}`);
        }
        num = num * FIFTY_EIGHT + BigInt(value);
    }

    // BigInt drops leading zero bits, so pad to even length for hexToBytes and
    // restore leading zero bytes (base58 encodes each as a leading '1').
    let hex = num.toString(16);
    if (hex.length % 2) hex = '0' + hex;
    const bytes = num === BigInt(0) ? new Uint8Array(0) : hexToBytes(hex);

    let leadingZeros = 0;
    for (let i = 0; i < str.length && str[i] === '1'; i++) leadingZeros++;
    if (leadingZeros === 0) return bytes;

    const out = new Uint8Array(leadingZeros + bytes.length);
    out.set(bytes, leadingZeros);
    return out;
}

/**
 * Get encryption key from environment
 */
export function getEncryptionKey(): string {
    const key = process.env.CERTIFICATE_ENCRYPTION_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || 'makt-dev-encryption-key-32bytes-secure!';
    return key;
}
