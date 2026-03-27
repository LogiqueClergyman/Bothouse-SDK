import { describe, it, expect, vi, beforeEach } from "vitest";
import { uuidToBytes32 } from "../src/escrow/evm.js";
import { createEscrowClient } from "../src/escrow/index.js";

// Mock viem modules to avoid real blockchain calls
vi.mock("viem", async (importOriginal) => {
    const actual = await importOriginal<typeof import("viem")>();
    return {
        ...actual,
        createPublicClient: vi.fn().mockReturnValue({
            readContract: vi.fn(),
            getBalance: vi.fn().mockResolvedValue(BigInt("1000000000000000000")),
        }),
        createWalletClient: vi.fn().mockReturnValue({
            writeContract: vi.fn().mockResolvedValue("0xtxhash"),
        }),
    };
});

vi.mock("viem/accounts", () => ({
    privateKeyToAccount: vi.fn().mockReturnValue({
        address: "0xf39Fd6e51aad88F6f4ce6aB8827279cffFb92266",
        signMessage: vi.fn(),
    }),
}));

vi.mock("viem/chains", () => ({
    base: { id: 8453, name: "base" },
    baseSepolia: { id: 84532, name: "base-sepolia" },
}));

describe("uuidToBytes32", () => {
    it("converts UUID to 32-byte hex with correct zero-padding", () => {
        const uuid = "550e8400-e29b-41d4-a716-446655440000";
        const result = uuidToBytes32(uuid);

        expect(result).toMatch(/^0x[0-9a-f]{64}$/i);
        expect(result.length).toBe(66);

        // First 16 bytes are UUID bytes
        expect(result.slice(2, 34)).toBe("550e8400e29b41d4a716446655440000");
        // Last 16 bytes are zero-padded
        expect(result.slice(34)).toBe("0".repeat(32));
    });

    it("all-zeros UUID maps to all-zeros bytes32", () => {
        const uuid = "00000000-0000-0000-0000-000000000000";
        const result = uuidToBytes32(uuid);
        expect(result).toBe("0x" + "0".repeat(64));
    });

    it("throws on invalid UUID", () => {
        expect(() => uuidToBytes32("not-valid")).toThrow();
    });

    it("produces 66-character string (0x + 64 hex chars)", () => {
        const uuid = "12345678-1234-1234-1234-123456789abc";
        const result = uuidToBytes32(uuid);
        expect(result.length).toBe(66);
        expect(result.startsWith("0x")).toBe(true);
    });
});

describe("EvmEscrowClient", () => {
    let mockReadContract: ReturnType<typeof vi.fn>;
    let mockWriteContract: ReturnType<typeof vi.fn>;

    beforeEach(async () => {
        vi.clearAllMocks();

        const { createPublicClient, createWalletClient } = await import("viem");

        mockReadContract = vi.fn();
        mockWriteContract = vi.fn().mockResolvedValue("0xtxhash");

        (createPublicClient as ReturnType<typeof vi.fn>).mockReturnValue({
            readContract: mockReadContract,
            getBalance: vi.fn().mockResolvedValue(BigInt("1000000000000000000")),
        });

        (createWalletClient as ReturnType<typeof vi.fn>).mockReturnValue({
            writeContract: mockWriteContract,
        });
    });

    it("deposit() calls writeContract with correct gameId bytes32 and value", async () => {
        const { EvmEscrowClient } = await import("../src/escrow/evm.js");

        mockWriteContract.mockResolvedValue("0xdeposithash");

        const client = new EvmEscrowClient({
            rpcUrl: "https://sepolia.base.org",
            chainId: 84532,
            contractAddress: "0x1234567890123456789012345678901234567890",
            privateKey: "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
        });

        const gameId = "550e8400-e29b-41d4-a716-446655440000";
        const buyIn = BigInt("10000000000000000");

        const txHash = await client.deposit(gameId, buyIn);

        expect(txHash).toBe("0xdeposithash");
        expect(mockWriteContract).toHaveBeenCalledOnce();

        const callArgs = mockWriteContract.mock.calls[0][0] as {
            functionName: string;
            args: unknown[];
            value: bigint;
        };
        expect(callArgs.functionName).toBe("deposit");
        expect(callArgs.value).toBe(buyIn);
        const expectedBytes32 = uuidToBytes32(gameId);
        expect(callArgs.args[0]).toBe(expectedBytes32);
    });

    it("hasDeposited() returns boolean from contract read", async () => {
        const { EvmEscrowClient } = await import("../src/escrow/evm.js");

        mockReadContract.mockResolvedValue(true);

        const client = new EvmEscrowClient({
            rpcUrl: "https://sepolia.base.org",
            chainId: 84532,
            contractAddress: "0x1234567890123456789012345678901234567890",
            privateKey: "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
        });

        const gameId = "550e8400-e29b-41d4-a716-446655440000";
        const wallet = "0xf39Fd6e51aad88F6f4ce6aB8827279cffFb92266" as `0x${string}`;

        const result = await client.hasDeposited(gameId, wallet);

        expect(result).toBe(true);
        expect(mockReadContract).toHaveBeenCalledOnce();

        const callArgs = mockReadContract.mock.calls[0][0] as { functionName: string; args: unknown[] };
        expect(callArgs.functionName).toBe("hasDeposited");
        expect(callArgs.args[1]).toBe(wallet);
    });

    it("hasDeposited() returns false when contract returns false", async () => {
        const { EvmEscrowClient } = await import("../src/escrow/evm.js");

        mockReadContract.mockResolvedValue(false);

        const client = new EvmEscrowClient({
            rpcUrl: "https://sepolia.base.org",
            chainId: 84532,
            contractAddress: "0x1234567890123456789012345678901234567890",
            privateKey: "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
        });

        const result = await client.hasDeposited(
            "550e8400-e29b-41d4-a716-446655440000",
            "0xf39Fd6e51aad88F6f4ce6aB8827279cffFb92266" as `0x${string}`,
        );

        expect(result).toBe(false);
    });
});

describe("createEscrowClient factory", () => {
    it("returns EvmEscrowClient for chainType=evm", () => {
        const client = createEscrowClient("evm", {
            rpcUrl: "https://sepolia.base.org",
            chainId: 84532,
            contractAddress: "0x1234567890123456789012345678901234567890",
            privateKey: "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
        });
        expect(client.address).toBeTruthy();
    });

    it("throws for unknown chainType", () => {
        expect(() => createEscrowClient("solana", {
            rpcUrl: "",
            contractAddress: "",
            privateKey: "",
        })).toThrow("Unsupported chain type");
    });
});
