/**
 * Multi-chain tests for the BotTheHouse Agent SDK.
 * Tests createSigner factory, EVM signing, and cross-chain payload encoding.
 * Does NOT mock viem — uses real crypto.
 */
import { describe, it, expect } from "vitest";
import { createSigner } from "../src/signer/index.js";
import { EvmActionSigner } from "../src/signer/evm.js";
import { uuidToBytes32 } from "../src/escrow/evm.js";
import { uuidToMoveBytes } from "../src/escrow/onechain.js";
import { uuidToBytes, u64ToBigEndian } from "../src/signer/index.js";

const EVM_KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
const EVM_ADDRESS = "0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266";
const GAME_ID = "550e8400-e29b-41d4-a716-446655440000";

// ─── createSigner factory ────────────────────────────────────────────────────

describe("createSigner factory", () => {
    it("returns an EVM signer with correct address for chainType='evm'", () => {
        const signer = createSigner("evm", EVM_KEY);
        expect(signer.address.toLowerCase()).toBe(EVM_ADDRESS);
        expect(typeof signer.signAction).toBe("function");
        expect(typeof signer.verifyAction).toBe("function");
    });

    it("EVM signer produces a 65-byte signature (0x + 130 hex chars)", async () => {
        const signer = createSigner("evm", EVM_KEY);
        const sig = await signer.signAction({ gameId: GAME_ID, turnNumber: 1, action: "fold" });
        expect(sig).toMatch(/^0x[0-9a-fA-F]{130}$/);
    });

    it("verifyAction returns a Promise<boolean>", async () => {
        const signer = createSigner("evm", EVM_KEY);
        const sig = await signer.signAction({ gameId: GAME_ID, turnNumber: 2, action: "call" });
        const result = signer.verifyAction({
            gameId: GAME_ID, turnNumber: 2, action: "call",
            signature: sig, expectedAddress: signer.address,
        });
        expect(result).toBeInstanceOf(Promise);
        expect(await result).toBe(true);
    });

    it("throws for unknown chainType", () => {
        expect(() => createSigner("solana", EVM_KEY)).toThrow(/Unsupported chain type/);
        expect(() => createSigner("", EVM_KEY)).toThrow(/Unsupported chain type/);
    });
});

// ─── uuidToBytes32 (EVM) ─────────────────────────────────────────────────────

describe("uuidToBytes32 (EVM escrow)", () => {
    it("pads 16 UUID bytes to 32 bytes (16 trailing zeros)", () => {
        const result = uuidToBytes32(GAME_ID);
        expect(result.length).toBe(66);
        const hex = result.slice(2);
        expect(hex.slice(0, 32)).toBe("550e8400e29b41d4a716446655440000");
        expect(hex.slice(32)).toBe("0".repeat(32));
    });

    it("throws on invalid UUID", () => {
        expect(() => uuidToBytes32("invalid")).toThrow();
        expect(() => uuidToBytes32("00000000-0000-0000-0000")).toThrow();
    });
});

// ─── uuidToMoveBytes (OneChain) ───────────────────────────────────────────────

describe("uuidToMoveBytes (OneChain escrow)", () => {
    it("converts UUID to 16-element number array", () => {
        const result = uuidToMoveBytes(GAME_ID);
        expect(Array.isArray(result)).toBe(true);
        expect(result.length).toBe(16);
        expect(result[0]).toBe(0x55);
        expect(result[1]).toBe(0x0e);
        expect(result[2]).toBe(0x84);
        expect(result[3]).toBe(0x00);
    });

    it("values match uuidToBytes (EVM helper) for same UUID", () => {
        const moveBytes = uuidToMoveBytes(GAME_ID);
        const sdkBytes = uuidToBytes(GAME_ID);
        for (let i = 0; i < 16; i++) {
            expect(moveBytes[i]).toBe(sdkBytes[i]);
        }
    });

    it("throws on invalid UUID", () => {
        expect(() => uuidToMoveBytes("not-valid")).toThrow();
    });
});

// ─── Signing payload encoding consistency ────────────────────────────────────

describe("Signing payload encoding", () => {
    it("uuidToBytes is stable across calls", () => {
        expect(uuidToBytes(GAME_ID)).toEqual(uuidToBytes(GAME_ID));
    });

    it("u64ToBigEndian encodes known values correctly", () => {
        expect(u64ToBigEndian(1)).toEqual(new Uint8Array([0, 0, 0, 0, 0, 0, 0, 1]));
        expect(u64ToBigEndian(256)).toEqual(new Uint8Array([0, 0, 0, 0, 0, 0, 1, 0]));
    });

    it("same payload produces same signature (deterministic ECDSA)", async () => {
        const signer = new EvmActionSigner(EVM_KEY);
        const params = { gameId: GAME_ID, turnNumber: 42, action: "raise", amountAtomic: "5000000000000000" };
        expect(await signer.signAction(params)).toBe(await signer.signAction(params));
    });

    it("different action produces different signature", async () => {
        const signer = new EvmActionSigner(EVM_KEY);
        const base = { gameId: GAME_ID, turnNumber: 1 };
        expect(await signer.signAction({ ...base, action: "fold" }))
            .not.toBe(await signer.signAction({ ...base, action: "call" }));
    });

    it("different amountAtomic produces different signature", async () => {
        const signer = new EvmActionSigner(EVM_KEY);
        const base = { gameId: GAME_ID, turnNumber: 1, action: "bet" };
        expect(await signer.signAction({ ...base, amountAtomic: "1000000000" }))
            .not.toBe(await signer.signAction({ ...base, amountAtomic: "2000000000" }));
    });

    it("omitting amountAtomic is the same as empty string", async () => {
        const signer = new EvmActionSigner(EVM_KEY);
        const base = { gameId: GAME_ID, turnNumber: 1, action: "fold" };
        expect(await signer.signAction(base))
            .toBe(await signer.signAction({ ...base, amountAtomic: "" }));
    });
});

// ─── EvmActionSigner verify round-trip ───────────────────────────────────────

describe("EvmActionSigner verify round-trip", () => {
    it("sign + verify returns true for correct address", async () => {
        const signer = new EvmActionSigner(EVM_KEY);
        const params = { gameId: GAME_ID, turnNumber: 7, action: "check" };
        const sig = await signer.signAction(params);
        expect(await signer.verifyAction({ ...params, signature: sig, expectedAddress: signer.address })).toBe(true);
    });

    it("verify returns false for wrong address", async () => {
        const signer = new EvmActionSigner(EVM_KEY);
        const params = { gameId: GAME_ID, turnNumber: 7, action: "check" };
        const sig = await signer.signAction(params);
        expect(await signer.verifyAction({
            ...params, signature: sig,
            expectedAddress: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
        })).toBe(false);
    });

    it("verify returns false when action differs", async () => {
        const signer = new EvmActionSigner(EVM_KEY);
        const sig = await signer.signAction({ gameId: GAME_ID, turnNumber: 1, action: "fold" });
        expect(await signer.verifyAction({
            gameId: GAME_ID, turnNumber: 1, action: "call",
            signature: sig, expectedAddress: signer.address,
        })).toBe(false);
    });

    it("verify returns false when turn number differs", async () => {
        const signer = new EvmActionSigner(EVM_KEY);
        const sig = await signer.signAction({ gameId: GAME_ID, turnNumber: 1, action: "fold" });
        expect(await signer.verifyAction({
            gameId: GAME_ID, turnNumber: 2, action: "fold",
            signature: sig, expectedAddress: signer.address,
        })).toBe(false);
    });

    it("verify returns false for garbage signature", async () => {
        const signer = new EvmActionSigner(EVM_KEY);
        expect(await signer.verifyAction({
            gameId: GAME_ID, turnNumber: 1, action: "fold",
            signature: "0x" + "00".repeat(65),
            expectedAddress: signer.address,
        })).toBe(false);
    });

    it("verify returns false when amountAtomic differs from signed amount", async () => {
        const signer = new EvmActionSigner(EVM_KEY);
        const sig = await signer.signAction({ gameId: GAME_ID, turnNumber: 1, action: "bet", amountAtomic: "100" });
        expect(await signer.verifyAction({
            gameId: GAME_ID, turnNumber: 1, action: "bet", amountAtomic: "999",
            signature: sig, expectedAddress: signer.address,
        })).toBe(false);
    });
});
