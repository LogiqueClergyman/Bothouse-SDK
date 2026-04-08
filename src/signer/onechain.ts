import { createRequire } from "node:module";
import type { ActionSigner } from "./index.js";
import { uuidToBytes, u64ToBigEndian } from "./index.js";

const require = createRequire(import.meta.url);

export class OneChainActionSigner implements ActionSigner {
    private keypair: any;  // Ed25519Keypair from @onelabs/sui
    private _address: string;

    constructor(privateKey: string) {
        const { Ed25519Keypair } = require("@onelabs/sui/keypairs/ed25519");
        const secretBytes = Buffer.from(privateKey.replace(/^0x/, ""), "hex");
        this.keypair = Ed25519Keypair.fromSecretKey(secretBytes);
        this._address = this.keypair.getPublicKey().toSuiAddress();
    }

    get address(): string {
        return this._address;
    }

    /**
     * Sign a game action using Ed25519 over sha256 of the payload.
     *
     * message_bytes = sha256(uuid_bytes(16) ++ turn_u64_be(8) ++ action_utf8 ++ amount_utf8)
     * signature = ed25519_sign(message_bytes, keypair)
     * Returns 0x-prefixed 64-byte hex signature.
     *
     * NOTE: Ed25519 cannot recover the signer address from the signature.
     * The backend verifies against the agent's registered public key.
     */
    async signAction(params: {
        gameId: string;
        turnNumber: number;
        action: string;
        amountAtomic?: string;
    }): Promise<string> {
        const { createHash } = await import("crypto");

        const parts: Buffer[] = [
            Buffer.from(uuidToBytes(params.gameId)),
            Buffer.from(u64ToBigEndian(params.turnNumber)),
            Buffer.from(params.action, "utf8"),
            Buffer.from(params.amountAtomic ?? "", "utf8"),
        ];
        const payload = Buffer.concat(parts);

        const digest = createHash("sha256").update(payload).digest();
        const sigBytes: Uint8Array = await this.keypair.sign(digest);
        return "0x" + Buffer.from(sigBytes).toString("hex");
    }

    async verifyAction(params: {
        gameId: string;
        turnNumber: number;
        action: string;
        amountAtomic?: string;
        signature: string;
        expectedAddress: string;
    }): Promise<boolean> {
        // Ed25519 verification requires the public key, not just the address.
        // Use the keypair's public key if expectedAddress matches this signer,
        // otherwise this cannot be verified without loading the remote public key.
        if (params.expectedAddress.toLowerCase() !== this._address.toLowerCase()) {
            return false;
        }
        // For self-verification (testing), reconstruct and verify
        const { createHash } = await import("crypto");
        const parts: Buffer[] = [
            Buffer.from(uuidToBytes(params.gameId)),
            Buffer.from(u64ToBigEndian(params.turnNumber)),
            Buffer.from(params.action, "utf8"),
            Buffer.from(params.amountAtomic ?? "", "utf8"),
        ];
        const payload = Buffer.concat(parts);
        const digest = createHash("sha256").update(payload).digest();
        const sigBytes = Buffer.from(params.signature.replace(/^0x/, ""), "hex");
        try {
            return this.keypair.getPublicKey().verify(digest, sigBytes);
        } catch {
            return false;
        }
    }
}
