import {
    createPublicClient,
    createWalletClient,
    http,
    type Hex,
    type Address,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { base, baseSepolia } from "viem/chains";
import type { EscrowClient, EscrowConfig } from "./index.js";

// Minimal ABI for the BotTheHouseEscrow Solidity contract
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
 * Convert UUID string to bytes32 (16 UUID bytes + 16 zero bytes = 32 bytes total).
 */
export function uuidToBytes32(uuid: string): Hex {
    const hex = uuid.replace(/-/g, "");
    if (hex.length !== 32) throw new Error(`Invalid UUID: ${uuid}`);
    return `0x${hex}${"00".repeat(16)}`;
}

function getChain(chainId: number) {
    if (chainId === base.id) return base;
    if (chainId === baseSepolia.id) return baseSepolia;
    return {
        id: chainId,
        name: "custom",
        nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
        rpcUrls: { default: { http: [] as string[] } },
    };
}

export class EvmEscrowClient implements EscrowClient {
    private publicClient: ReturnType<typeof createPublicClient>;
    private walletClient: ReturnType<typeof createWalletClient>;
    private contractAddress: Address;
    private account: ReturnType<typeof privateKeyToAccount>;

    constructor(config: EscrowConfig) {
        const chainId = config.chainId ?? 84532; // Base Sepolia default
        const chain = getChain(chainId);
        const transport = http(config.rpcUrl);

        this.account = privateKeyToAccount(config.privateKey as Hex);
        this.contractAddress = config.contractAddress as Address;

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

    get address(): string {
        return this.account.address;
    }

    async deposit(gameId: string, buyInAtomic: bigint): Promise<string> {
        const gameIdBytes32 = uuidToBytes32(gameId);
        const hash = await this.walletClient.writeContract({
            address: this.contractAddress,
            abi: ESCROW_ABI,
            functionName: "deposit",
            args: [gameIdBytes32 as Hex],
            value: buyInAtomic,
            account: this.account,
            chain: null,
        });
        return hash;
    }

    async hasDeposited(gameId: string, wallet: string): Promise<boolean> {
        const gameIdBytes32 = uuidToBytes32(gameId);
        const result = await this.publicClient.readContract({
            address: this.contractAddress,
            abi: ESCROW_ABI,
            functionName: "hasDeposited",
            args: [gameIdBytes32 as Hex, wallet as Address],
        });
        return result as boolean;
    }

    async getGame(gameId: string): Promise<{
        buyIn: bigint;
        totalPot: bigint;
        status: number;
        resultHash: string;
        players: string[];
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

    async getBalance(): Promise<bigint> {
        return this.publicClient.getBalance({ address: this.account.address });
    }
}
