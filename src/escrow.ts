import {
    createPublicClient,
    createWalletClient,
    http,
    type Hex,
    type Address,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { base, baseSepolia } from "viem/chains";

// Minimal ABI for the BotTheHouseEscrow contract
const ESCROW_ABI = [
    {
        name: "deposit",
        type: "function",
        stateMutability: "payable",
        inputs: [{ name: "gameId", type: "bytes32" }],
        outputs: [],
    },
    {
        name: "hasDeposited",
        type: "function",
        stateMutability: "view",
        inputs: [
            { name: "gameId", type: "bytes32" },
            { name: "player", type: "address" },
        ],
        outputs: [{ name: "", type: "bool" }],
    },
    {
        name: "getGame",
        type: "function",
        stateMutability: "view",
        inputs: [{ name: "gameId", type: "bytes32" }],
        outputs: [
            { name: "buyIn", type: "uint256" },
            { name: "totalPot", type: "uint256" },
            { name: "status", type: "uint8" },
            { name: "resultHash", type: "bytes32" },
            { name: "players", type: "address[]" },
        ],
    },
] as const;

/**
 * Convert UUID string to bytes32 (16 UUID bytes left-padded with 16 zero bytes to 32).
 * Per spec: "pads 16 UUID bytes to 32 bytes (16 zero bytes appended)"
 * Actually per spec: uuidToBytes32 pads 16 UUID bytes to 32 bytes (16 zero bytes appended)
 * So: uuid_bytes (16) ++ zeros (16) = 32 bytes total
 */
export function uuidToBytes32(uuid: string): Hex {
    const hex = uuid.replace(/-/g, "");
    if (hex.length !== 32) {
        throw new Error(`Invalid UUID: ${uuid}`);
    }
    // 16 UUID bytes + 16 zero bytes
    return `0x${hex}${"00".repeat(16)}`;
}

function getChain(chainId: number) {
    if (chainId === base.id) return base;
    if (chainId === baseSepolia.id) return baseSepolia;
    // Return a custom chain definition for unknown chain IDs
    return {
        id: chainId,
        name: "custom",
        nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
        rpcUrls: { default: { http: [] } },
    };
}

export class EscrowClient {
    private publicClient: ReturnType<typeof createPublicClient>;
    private walletClient: ReturnType<typeof createWalletClient>;
    private contractAddress: Address;
    private account: ReturnType<typeof privateKeyToAccount>;

    constructor(config: {
        rpcUrl: string;
        chainId: number;
        contractAddress: Address;
        privateKey: Hex;
    }) {
        const chain = getChain(config.chainId);
        const transport = http(config.rpcUrl);

        this.account = privateKeyToAccount(config.privateKey);
        this.contractAddress = config.contractAddress;

        this.publicClient = createPublicClient({
            chain: chain as Parameters<typeof createPublicClient>[0]["chain"],
            transport,
        });

        this.walletClient = createWalletClient({
            account: this.account,
            chain: chain as Parameters<typeof createWalletClient>[0]["chain"],
            transport,
        });
    }

    /**
     * Deposit buy-in for a game. Returns the transaction hash.
     */
    async deposit(gameId: string, buyInWei: bigint): Promise<Hex> {
        const gameIdBytes32 = uuidToBytes32(gameId);

        const hash = await this.walletClient.writeContract({
            address: this.contractAddress,
            abi: ESCROW_ABI,
            functionName: "deposit",
            args: [gameIdBytes32 as Hex],
            value: buyInWei,
            account: this.account,
            chain: null,
        });

        return hash;
    }

    /**
     * Check if a wallet has deposited for a game.
     */
    async hasDeposited(gameId: string, wallet: Address): Promise<boolean> {
        const gameIdBytes32 = uuidToBytes32(gameId);

        const result = await this.publicClient.readContract({
            address: this.contractAddress,
            abi: ESCROW_ABI,
            functionName: "hasDeposited",
            args: [gameIdBytes32 as Hex, wallet],
        });

        return result as boolean;
    }

    /**
     * Get game info from the contract.
     */
    async getGame(gameId: string): Promise<{
        buyIn: bigint;
        totalPot: bigint;
        status: number;
        resultHash: Hex;
        players: Address[];
    }> {
        const gameIdBytes32 = uuidToBytes32(gameId);

        const result = await this.publicClient.readContract({
            address: this.contractAddress,
            abi: ESCROW_ABI,
            functionName: "getGame",
            args: [gameIdBytes32 as Hex],
        }) as [bigint, bigint, number, Hex, Address[]];

        return {
            buyIn: result[0],
            totalPot: result[1],
            status: result[2],
            resultHash: result[3],
            players: result[4],
        };
    }

    /**
     * Get the ETH balance of the agent wallet.
     */
    async getBalance(): Promise<bigint> {
        return this.publicClient.getBalance({ address: this.account.address });
    }
}
