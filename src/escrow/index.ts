export interface EscrowConfig {
    rpcUrl: string;
    contractAddress: string;    // EVM address or OneChain package ID
    privateKey: string;         // Chain-specific private key format
    chainId?: number;           // EVM only
}

export interface EscrowClient {
    /** The wallet address of this escrow client. */
    readonly address: string;

    /**
     * Deposit buy-in for a game. Returns the transaction hash/digest.
     */
    deposit(gameId: string, buyInAtomic: bigint): Promise<string>;

    /**
     * Check if a wallet has deposited for a game.
     */
    hasDeposited(gameId: string, wallet: string): Promise<boolean>;

    /**
     * Get game info from the contract/package.
     */
    getGame(gameId: string): Promise<{
        buyIn: bigint;
        totalPot: bigint;
        status: number;
        resultHash: string;
        players: string[];
    }>;

    /**
     * Get the native token balance of the agent wallet (in atomic units).
     */
    getBalance(): Promise<bigint>;
}

export { EvmEscrowClient, uuidToBytes32 } from "./evm.js";
export { OneChainEscrowClient, uuidToMoveBytes } from "./onechain.js";

import { EvmEscrowClient } from "./evm.js";
import { OneChainEscrowClient } from "./onechain.js";

/**
 * Factory: returns the correct EscrowClient for the given chain type.
 */
export function createEscrowClient(chainType: string, config: EscrowConfig): EscrowClient {
    switch (chainType) {
        case "evm":
            return new EvmEscrowClient(config);
        case "onechain":
            return new OneChainEscrowClient(config);
        default:
            throw new Error(`Unsupported chain type: "${chainType}". Expected "evm" or "onechain".`);
    }
}
