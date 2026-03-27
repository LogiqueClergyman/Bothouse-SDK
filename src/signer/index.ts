export interface ActionSigner {
    /** The wallet address derived from the private key. */
    readonly address: string;

    /**
     * Sign a game action per the BotTheHouse protocol (see spec §15).
     * Returns the hex-encoded signature string.
     */
    signAction(params: {
        gameId: string;
        turnNumber: number;
        action: string;
        amountAtomic?: string;
    }): Promise<string>;

    /**
     * Verify a signature locally (for debugging/testing).
     */
    verifyAction(params: {
        gameId: string;
        turnNumber: number;
        action: string;
        amountAtomic?: string;
        signature: string;
        expectedAddress: string;
    }): Promise<boolean>;
}

export { EvmActionSigner } from "./evm.js";
export { OneChainActionSigner } from "./onechain.js";

import { EvmActionSigner } from "./evm.js";
import { OneChainActionSigner } from "./onechain.js";

/**
 * Factory: returns the correct ActionSigner for the given chain type.
 * @param chainType - "evm" | "onechain"
 * @param privateKey - 0x-prefixed hex private key
 */
export function createSigner(chainType: string, privateKey: string): ActionSigner {
    switch (chainType) {
        case "evm":
            return new EvmActionSigner(privateKey);
        case "onechain":
            return new OneChainActionSigner(privateKey);
        default:
            throw new Error(`Unsupported chain type: "${chainType}". Expected "evm" or "onechain".`);
    }
}

// ─── Shared helpers ───────────────────────────────────────────────────────────

/**
 * Convert a UUID string to 16 raw bytes.
 * "550e8400-e29b-41d4-a716-446655440000" → Uint8Array(16)
 */
export function uuidToBytes(uuid: string): Uint8Array {
    const hex = uuid.replace(/-/g, "");
    if (hex.length !== 32) throw new Error(`Invalid UUID: ${uuid}`);
    const bytes = new Uint8Array(16);
    for (let i = 0; i < 16; i++) {
        bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    }
    return bytes;
}

/**
 * Encode a u64 as 8 bytes big-endian.
 */
export function u64ToBigEndian(n: number): Uint8Array {
    const buf = new Uint8Array(8);
    const view = new DataView(buf.buffer);
    // JS safe integer max is 2^53-1; for turn numbers this is fine
    view.setUint32(0, Math.floor(n / 0x100000000), false);
    view.setUint32(4, n >>> 0, false);
    return buf;
}
