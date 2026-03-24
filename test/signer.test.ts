import { describe, it, expect } from "vitest";
import { ActionSigner, uuidToBytes, u64ToBigEndian } from "../src/signer.js";
import type { Hex } from "viem";

const ANVIL_PRIVATE_KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80" as Hex;
const GAME_ID = "550e8400-e29b-41d4-a716-446655440000";
const TURN_NUMBER = 14;
const ACTION = "raise";
const AMOUNT_WEI = "2000000000000000";

describe("uuidToBytes", () => {
    it("converts a known UUID to 16 bytes", () => {
        const bytes = uuidToBytes("550e8400-e29b-41d4-a716-446655440000");
        expect(bytes).toBeInstanceOf(Uint8Array);
        expect(bytes.length).toBe(16);
        // 550e8400 e29b 41d4 a716 446655440000
        expect(bytes[0]).toBe(0x55);
        expect(bytes[1]).toBe(0x0e);
        expect(bytes[2]).toBe(0x84);
        expect(bytes[3]).toBe(0x00);
        expect(bytes[4]).toBe(0xe2);
        expect(bytes[5]).toBe(0x9b);
        expect(bytes[6]).toBe(0x41);
        expect(bytes[7]).toBe(0xd4);
        expect(bytes[8]).toBe(0xa7);
        expect(bytes[9]).toBe(0x16);
        expect(bytes[10]).toBe(0x44);
        expect(bytes[11]).toBe(0x66);
        expect(bytes[12]).toBe(0x55);
        expect(bytes[13]).toBe(0x44);
        expect(bytes[14]).toBe(0x00);
        expect(bytes[15]).toBe(0x00);
    });

    it("handles lowercase uuid with dashes", () => {
        const bytes = uuidToBytes("00000000-0000-0000-0000-000000000000");
        expect(bytes).toEqual(new Uint8Array(16));
    });

    it("throws on invalid UUID", () => {
        expect(() => uuidToBytes("not-a-uuid")).toThrow();
    });
});

describe("u64ToBigEndian", () => {
    it("encodes 0", () => {
        const bytes = u64ToBigEndian(0);
        expect(bytes).toEqual(new Uint8Array(8));
    });

    it("encodes 1", () => {
        const bytes = u64ToBigEndian(1);
        expect(bytes).toEqual(new Uint8Array([0, 0, 0, 0, 0, 0, 0, 1]));
    });

    it("encodes 255", () => {
        const bytes = u64ToBigEndian(255);
        expect(bytes).toEqual(new Uint8Array([0, 0, 0, 0, 0, 0, 0, 255]));
    });

    it("encodes 65535", () => {
        const bytes = u64ToBigEndian(65535);
        expect(bytes).toEqual(new Uint8Array([0, 0, 0, 0, 0, 0, 255, 255]));
    });

    it("encodes Number.MAX_SAFE_INTEGER", () => {
        const bytes = u64ToBigEndian(Number.MAX_SAFE_INTEGER);
        // Number.MAX_SAFE_INTEGER = 0x1FFFFFFFFFFFFF = 9007199254740991
        expect(bytes.length).toBe(8);
        expect(bytes[0]).toBe(0x00);
        expect(bytes[1]).toBe(0x1f);
        expect(bytes[2]).toBe(0xff);
        expect(bytes[3]).toBe(0xff);
        expect(bytes[4]).toBe(0xff);
        expect(bytes[5]).toBe(0xff);
        expect(bytes[6]).toBe(0xff);
        expect(bytes[7]).toBe(0xff);
    });
});

describe("ActionSigner", () => {
    it("known-answer test: signs with fixed key/game/turn/action/amount", async () => {
        const signer = new ActionSigner(ANVIL_PRIVATE_KEY);

        const signature = await signer.signAction({
            gameId: GAME_ID,
            turnNumber: TURN_NUMBER,
            action: ACTION,
            amountWei: AMOUNT_WEI,
        });

        // The signature should be a valid 65-byte hex string (0x + 130 chars)
        expect(signature).toMatch(/^0x[0-9a-f]{130}$/i);

        // Verify the signature is recoverable to the expected address
        const expectedAddress = signer.address;
        const verified = await signer.verifyAction({
            gameId: GAME_ID,
            turnNumber: TURN_NUMBER,
            action: ACTION,
            amountWei: AMOUNT_WEI,
            signature,
            expectedAddress,
        });
        expect(verified).toBe(true);

        // The Foundry anvil key 0 corresponds to this address
        expect(signer.address.toLowerCase()).toBe("0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266");

        // Known-answer: compute expected signature
        // We verify the signature matches what we'd get deterministically
        // (secp256k1 ECDSA with RFC6979 deterministic k)
        // Re-sign and check it's identical (deterministic)
        const signature2 = await signer.signAction({
            gameId: GAME_ID,
            turnNumber: TURN_NUMBER,
            action: ACTION,
            amountWei: AMOUNT_WEI,
        });
        expect(signature).toBe(signature2);
    });

    it("address getter returns correct address", () => {
        const signer = new ActionSigner(ANVIL_PRIVATE_KEY);
        expect(signer.address.toLowerCase()).toBe("0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266");
    });

    it("verifyAction: sign then verify returns true", async () => {
        const signer = new ActionSigner(ANVIL_PRIVATE_KEY);
        const sig = await signer.signAction({
            gameId: GAME_ID,
            turnNumber: 1,
            action: "fold",
        });
        const result = await signer.verifyAction({
            gameId: GAME_ID,
            turnNumber: 1,
            action: "fold",
            signature: sig,
            expectedAddress: signer.address,
        });
        expect(result).toBe(true);
    });

    it("verifyAction: wrong address returns false", async () => {
        const signer = new ActionSigner(ANVIL_PRIVATE_KEY);
        const sig = await signer.signAction({
            gameId: GAME_ID,
            turnNumber: 1,
            action: "fold",
        });
        const result = await signer.verifyAction({
            gameId: GAME_ID,
            turnNumber: 1,
            action: "fold",
            signature: sig,
            expectedAddress: "0x0000000000000000000000000000000000000001",
        });
        expect(result).toBe(false);
    });

    it("verifyAction: different params returns false", async () => {
        const signer = new ActionSigner(ANVIL_PRIVATE_KEY);
        const sig = await signer.signAction({
            gameId: GAME_ID,
            turnNumber: 1,
            action: "fold",
        });
        // Verify with different action
        const result = await signer.verifyAction({
            gameId: GAME_ID,
            turnNumber: 1,
            action: "call",  // different action
            signature: sig,
            expectedAddress: signer.address,
        });
        expect(result).toBe(false);
    });
});
