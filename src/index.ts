// Core
export { BaseAgent } from "./agent.js";
export { BotTheHouseClient } from "./client.js";
export { GamePoller } from "./poller.js";
export { Logger } from "./logger.js";

// Chain-pluggable interfaces + factories
export {
    type ActionSigner,
    createSigner,
    uuidToBytes,
    u64ToBigEndian,
} from "./signer/index.js";

export {
    type EscrowClient,
    type EscrowConfig,
    createEscrowClient,
} from "./escrow/index.js";

// Chain-specific implementations (for advanced use / direct instantiation)
export { EvmActionSigner } from "./signer/evm.js";
export { OneChainActionSigner } from "./signer/onechain.js";
export { EvmEscrowClient, uuidToBytes32 } from "./escrow/evm.js";
export { OneChainEscrowClient, uuidToMoveBytes } from "./escrow/onechain.js";

// Errors
export { BotTheHouseError, SigningError, EscrowError, TimeoutError } from "./errors.js";

// Types (re-export all)
export * from "./types.js";
