import { keccak256, type Hex, recoverAddress } from "viem";
import { privateKeyToAccount } from "viem/accounts";

/**
 * Convert a UUID string to 16 raw bytes.
 * "550e8400-e29b-41d4-a716-446655440000" → Uint8Array(16)
 */
export function uuidToBytes(uuid: string): Uint8Array {
    // Strip dashes and decode hex
    const hex = uuid.replace(/-/g, "");
    if (hex.length !== 32) {
        throw new Error(`Invalid UUID: ${uuid}`);
    }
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
    const bytes = new Uint8Array(8);
    let remaining = BigInt(n);
    for (let i = 7; i >= 0; i--) {
        bytes[i] = Number(remaining & 0xffn);
        remaining = remaining >> 8n;
    }
    return bytes;
}

function buildRawBytes(params: {
    gameId: string;
    turnNumber: number;
    action: string;
    amountWei?: string;
}): Uint8Array {
    const { gameId, turnNumber, action, amountWei } = params;

    const gameIdBytes = uuidToBytes(gameId);
    const turnBytes = u64ToBigEndian(turnNumber);
    const actionBytes = new TextEncoder().encode(action);
    const amountBytes = new TextEncoder().encode(amountWei ?? "");

    const totalLength =
        gameIdBytes.length + turnBytes.length + actionBytes.length + amountBytes.length;
    const rawBytes = new Uint8Array(totalLength);
    let offset = 0;
    rawBytes.set(gameIdBytes, offset);
    offset += gameIdBytes.length;
    rawBytes.set(turnBytes, offset);
    offset += turnBytes.length;
    rawBytes.set(actionBytes, offset);
    offset += actionBytes.length;
    rawBytes.set(amountBytes, offset);

    return rawBytes;
}

export class ActionSigner {
    private account: ReturnType<typeof privateKeyToAccount>;

    constructor(privateKey: Hex) {
        this.account = privateKeyToAccount(privateKey);
    }

    get address(): string {
        return this.account.address;
    }

    /**
     * Sign a game action per the BotTheHouse protocol.
     *
     * raw_bytes = game_id_as_uuid_bytes (16 bytes)
     *   ++ turn_number_as_u64_big_endian (8 bytes)
     *   ++ action_as_utf8_bytes
     *   ++ amount_wei_as_utf8_bytes (empty string if no amount)
     *
     * msgHash = keccak256(raw_bytes)
     * signature = EIP-191 personal_sign(msgHash, private_key)
     */
    async signAction(params: {
        gameId: string;
        turnNumber: number;
        action: string;
        amountWei?: string;
    }): Promise<Hex> {
        const rawBytes = buildRawBytes(params);

        // Hash with keccak256
        const msgHash = keccak256(rawBytes);

        // Sign with EIP-191 personal_sign via viem
        // message: { raw: msgHash } tells viem to sign the hash bytes directly
        // viem will prepend "\x19Ethereum Signed Message:\n32" and keccak256 again
        const signature = await this.account.signMessage({
            message: { raw: msgHash as Hex },
        });

        return signature;
    }

    /**
     * Verify a signature locally (for debugging).
     */
    async verifyAction(params: {
        gameId: string;
        turnNumber: number;
        action: string;
        amountWei?: string;
        signature: Hex;
        expectedAddress: string;
    }): Promise<boolean> {
        const { expectedAddress, signature } = params;

        try {
            const rawBytes = buildRawBytes(params);
            const msgHash = keccak256(rawBytes);

            // viem's recoverAddress for personal_sign: it re-applies the EIP-191 prefix
            // We need the final hash that was actually signed.
            // EIP-191: "\x19Ethereum Signed Message:\n" + len + msgHash
            const prefix = `\x19Ethereum Signed Message:\n${32}`;
            const prefixBytes = new TextEncoder().encode(prefix);
            const msgHashBytes = hexToBytes(msgHash as Hex);

            const fullMessage = new Uint8Array(prefixBytes.length + msgHashBytes.length);
            fullMessage.set(prefixBytes, 0);
            fullMessage.set(msgHashBytes, prefixBytes.length);

            const finalHash = keccak256(fullMessage) as Hex;

            const recovered = await recoverAddress({ hash: finalHash, signature });
            return recovered.toLowerCase() === expectedAddress.toLowerCase();
        } catch {
            return false;
        }
    }
}

function hexToBytes(hex: Hex): Uint8Array {
    const h = hex.startsWith("0x") ? hex.slice(2) : hex;
    const bytes = new Uint8Array(h.length / 2);
    for (let i = 0; i < bytes.length; i++) {
        bytes[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
    }
    return bytes;
}
