import { keccak256, recoverAddress, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import type { ActionSigner } from "./index.js";
import { uuidToBytes, u64ToBigEndian } from "./index.js";

export class EvmActionSigner implements ActionSigner {
    private account: ReturnType<typeof privateKeyToAccount>;

    constructor(privateKey: string) {
        this.account = privateKeyToAccount(privateKey as Hex);
    }

    get address(): string {
        return this.account.address;
    }

    /**
     * Sign a game action using EIP-191 personal_sign over keccak256 of the payload.
     *
     * message_bytes = keccak256(uuid_bytes(16) ++ turn_u64_be(8) ++ action_utf8 ++ amount_utf8)
     * signature = EIP-191 personal_sign(message_bytes, private_key)
     * Returns 0x-prefixed 65-byte signature.
     */
    async signAction(params: {
        gameId: string;
        turnNumber: number;
        action: string;
        amountAtomic?: string;
    }): Promise<string> {
        const { keccak256 } = await import("viem");
        const parts = [
            uuidToBytes(params.gameId),
            u64ToBigEndian(params.turnNumber),
            new TextEncoder().encode(params.action),
            new TextEncoder().encode(params.amountAtomic ?? ""),
        ];
        const totalLen = parts.reduce((acc, p) => acc + p.length, 0);
        const payload = new Uint8Array(totalLen);
        let offset = 0;
        for (const p of parts) {
            payload.set(p, offset);
            offset += p.length;
        }

        const msgHash = keccak256(payload);
        // EIP-191 personal_sign wraps the hash in an Ethereum prefix
        const signature = await this.account.signMessage({ message: { raw: msgHash } });
        return signature;
    }

    async verifyAction(params: {
        gameId: string;
        turnNumber: number;
        action: string;
        amountAtomic?: string;
        signature: string;
        expectedAddress: string;
    }): Promise<boolean> {
        try {
            // Rebuild the exact same payload that was signed
            const parts = [
                uuidToBytes(params.gameId),
                u64ToBigEndian(params.turnNumber),
                new TextEncoder().encode(params.action),
                new TextEncoder().encode(params.amountAtomic ?? ""),
            ];
            const totalLen = parts.reduce((acc, p) => acc + p.length, 0);
            const payload = new Uint8Array(totalLen);
            let offset = 0;
            for (const p of parts) { payload.set(p, offset); offset += p.length; }

            const msgHash = keccak256(payload);

            // EIP-191: "\x19Ethereum Signed Message:\n32" + msgHash bytes
            const prefix = new TextEncoder().encode("\x19Ethereum Signed Message:\n32");
            const msgHashBytes = hexToBytes(msgHash);
            const full = new Uint8Array(prefix.length + msgHashBytes.length);
            full.set(prefix); full.set(msgHashBytes, prefix.length);
            const finalHash = keccak256(full) as Hex;

            const recovered = await recoverAddress({ hash: finalHash, signature: params.signature as Hex });
            return recovered.toLowerCase() === params.expectedAddress.toLowerCase();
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
