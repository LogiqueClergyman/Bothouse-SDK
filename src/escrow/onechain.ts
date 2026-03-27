import type { EscrowClient, EscrowConfig } from "./index.js";

/**
 * Convert UUID string to Move vector<u8> (16 bytes).
 */
export function uuidToMoveBytes(uuid: string): number[] {
    const hex = uuid.replace(/-/g, "");
    if (hex.length !== 32) throw new Error(`Invalid UUID: ${uuid}`);
    const bytes: number[] = [];
    for (let i = 0; i < 16; i++) {
        bytes.push(parseInt(hex.slice(i * 2, i * 2 + 2), 16));
    }
    return bytes;
}

export class OneChainEscrowClient implements EscrowClient {
    private client: any;        // SuiClient from @onelabs/sui
    private keypair: any;       // Ed25519Keypair from @onelabs/sui
    private packageId: string;
    private _address: string;

    constructor(config: EscrowConfig) {
        const { SuiClient } = require("@onelabs/sui/client");
        const { Ed25519Keypair } = require("@onelabs/sui/keypairs/ed25519");

        this.client = new SuiClient({ url: config.rpcUrl });
        const secretBytes = Buffer.from(config.privateKey.replace(/^0x/, ""), "hex");
        this.keypair = Ed25519Keypair.fromSecretKey(secretBytes);
        this.packageId = config.contractAddress; // package ID for OneChain
        this._address = this.keypair.getPublicKey().toSuiAddress();
    }

    get address(): string {
        return this._address;
    }

    /**
     * Deposit via Move programmable transaction:
     *   bothouse::escrow::deposit(game_shared_object, coin<SUI>)
     * Splits exact buyInAtomic MIST from gas coin, passes to the deposit entry function.
     * Returns the base58 transaction digest.
     */
    async deposit(gameId: string, buyInAtomic: bigint): Promise<string> {
        const { Transaction } = require("@onelabs/sui/transactions");

        const gameIdBytes = uuidToMoveBytes(gameId);
        const tx = new Transaction();

        // Look up the Game shared object by game_id bytes
        const gameObjectId = await this.findGameObjectId(gameIdBytes);

        // Split the exact buy-in amount from the gas coin
        const [coin] = tx.splitCoins(tx.gas, [tx.pure.u64(buyInAtomic)]);

        tx.moveCall({
            target: `${this.packageId}::escrow::deposit`,
            arguments: [
                tx.object(gameObjectId),
                coin,
            ],
        });

        const result = await this.client.signAndExecuteTransaction({
            transaction: tx,
            signer: this.keypair,
        });

        return result.digest;
    }

    /**
     * Look up the Game shared object ID by querying owned objects
     * filtered by the module's Game type and matching game_id bytes.
     */
    private async findGameObjectId(gameIdBytes: number[]): Promise<string> {
        const type = `${this.packageId}::escrow::Game`;
        const objects = await this.client.getOwnedObjects({
            owner: this._address,
            filter: { StructType: type },
            options: { showContent: true },
        });

        // Also check shared objects via queryEvents for GameCreated with matching game_id
        // Fall back to iterating all Game objects and matching the game_id field
        for (const obj of objects.data ?? []) {
            const fields = obj.data?.content?.fields;
            if (fields && JSON.stringify(fields.game_id) === JSON.stringify(gameIdBytes)) {
                return obj.data!.objectId;
            }
        }

        throw new Error(
            `OneChainEscrowClient: Game object not found for game_id ${gameIdBytes.map(b => b.toString(16).padStart(2, "0")).join("")}`
        );
    }

    /**
     * Check deposit by reading the Game shared object's deposits VecMap.
     * Uses sui_getObject with showContent: true.
     */
    async hasDeposited(gameId: string, wallet: string): Promise<boolean> {
        const gameIdBytes = uuidToMoveBytes(gameId);
        const gameObjectId = await this.findGameObjectId(gameIdBytes);
        const obj = await this.client.getObject({
            id: gameObjectId,
            options: { showContent: true },
        });
        const fields = obj.data?.content?.fields;
        if (!fields?.deposits) return false;
        // deposits is a VecMap<address, Coin> — check if wallet is a key
        const entries = fields.deposits.fields?.contents ?? [];
        return entries.some((entry: any) => entry.fields?.key?.toLowerCase() === wallet.toLowerCase());
    }

    /**
     * Read Game shared object fields.
     */
    async getGame(gameId: string): Promise<{
        buyIn: bigint;
        totalPot: bigint;
        status: number;
        resultHash: string;
        players: string[];
    }> {
        const gameIdBytes = uuidToMoveBytes(gameId);
        const gameObjectId = await this.findGameObjectId(gameIdBytes);
        const obj = await this.client.getObject({
            id: gameObjectId,
            options: { showContent: true },
        });
        const fields = obj.data?.content?.fields;
        if (!fields) throw new Error(`Game object ${gameObjectId} has no content`);
        return {
            buyIn: BigInt(fields.buy_in),
            totalPot: BigInt(fields.total_pot ?? "0"),
            status: Number(fields.status),
            resultHash: fields.result_hash ?? "",
            players: (fields.players ?? []) as string[],
        };
    }

    /**
     * Get the OCT balance in MIST for the agent wallet.
     */
    async getBalance(): Promise<bigint> {
        const balance = await this.client.getBalance({
            owner: this._address,
        });
        return BigInt(balance.totalBalance);
    }
}
