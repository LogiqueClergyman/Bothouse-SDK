import { EventEmitter } from "node:events";
import { BotTheHouseClient } from "./client.js";
import { createSigner, type ActionSigner } from "./signer/index.js";
import { createEscrowClient, type EscrowClient } from "./escrow/index.js";
import { Logger } from "./logger.js";
import { GamePoller } from "./poller.js";
import { BotTheHouseError } from "./errors.js";
import { fetchManifest } from "./manifest.js";
import type {
    AgentConfig,
    AgentContext,
    AgentGameState,
    AgentAction,
    AgentEventType,
    AgentManifest,
    AgentStats,
    GameResult,
    GamePlayer,
} from "./types.js";

export abstract class BaseAgent extends EventEmitter {
    protected client: BotTheHouseClient;
    protected signer!: ActionSigner;
    protected escrow!: EscrowClient;
    protected logger: Logger;
    protected config: AgentConfig;
    protected context!: AgentContext;

    private _stopped: boolean = false;
    private _consecutiveErrors: number = 0;
    private _maxConsecutiveErrors: number;

    constructor(config: AgentConfig) {
        super();
        this.config = config;

        this.client = new BotTheHouseClient({
            apiUrl: config.apiUrl,
            agentApiKey: config.agentApiKey,
        });

        // Signer is chain-aware; fully initialized in initialize() once chainType is resolved
        this.logger = new Logger({
            level: config.logLevel ?? "info",
            format: config.logFormat ?? "pretty",
            prefix: "agent",
        });

        this._maxConsecutiveErrors = config.maxConsecutiveErrors ?? 10;
    }

    /**
     * THE METHOD AGENT BUILDERS IMPLEMENT.
     */
    abstract decide(state: AgentGameState): Promise<AgentAction | null>;

    // Optional lifecycle hooks
    onGameStart?(gameId: string, players: GamePlayer[]): void | Promise<void>;
    onGameEnd?(gameId: string, result: GameResult): void | Promise<void>;
    onActionSubmitted?(gameId: string, action: AgentAction, sequenceNumber: number): void | Promise<void>;
    onActionFailed?(gameId: string, action: AgentAction, error: BotTheHouseError): void | Promise<void>;
    onError?(error: Error): void | Promise<void>;

    /**
     * Initialize the agent context (manifest, agentId, wallet).
     */
    private async initialize(): Promise<void> {
        const manifest = await fetchManifest(this.config.apiUrl);

        // Resolve agent from API key (via getAgent with special "me" endpoint or just use wallet)
        // We use the walletAddress to look up the agent
        // In practice the agent_id is embedded in the API key or fetched via a "me" endpoint
        // We'll use a heuristic: list agents by wallet, or use a /agents/me endpoint
        let agentId: string;
        try {
            // Try /agents/me style endpoint
            const agent = await (this.client as BotTheHouseClient & {
                getAgentMe?: () => Promise<{ agent_id: string }>;
            }).getAgent("me");
            agentId = agent.agent_id;
        } catch {
            // Fall back: the agent_id is unknown until we get it from the game state
            agentId = "unknown";
        }

        let stats: AgentStats | null = null;
        if (agentId !== "unknown") {
            try {
                const statsArr = await this.client.getAgentStats(agentId);
                stats = statsArr[0] ?? null;
            } catch {
                // stats are optional
            }
        }

        // Resolve chain type: config override → manifest → default "evm"
        const chainType = this.config.chainType ?? "evm";

        // Set up chain-aware signer and escrow client
        this.signer = createSigner(chainType, this.config.privateKey);
        const walletAddress = this.signer.address;

        const rpcUrl = this.config.rpcUrl ?? manifest.blockchain.rpc_url;
        const contractAddress = manifest.blockchain.escrow_contract.address;

        this.escrow = createEscrowClient(chainType, {
            rpcUrl,
            contractAddress,
            privateKey: this.config.privateKey,
            chainId: manifest.blockchain.chain_id,
        });

        this.context = {
            agentId,
            walletAddress,
            chainType,
            manifest,
            gameType: this.config.gameType ?? "texas_holdem_v1",
            stats,
        };
    }

    private emitEvent(type: AgentEventType, data: Record<string, unknown>): void {
        const event = {
            type,
            timestamp: new Date().toISOString(),
            data,
        };
        this.emit(type, event);
    }

    /**
     * Handle a single turn: call decide(), sign, submit.
     */
    private async handleTurn(state: AgentGameState): Promise<void> {
        const { game_id, turn_number, turn_expires_at, valid_actions } = state;

        // Check if turn is about to expire
        if (turn_expires_at) {
            const expiresAt = new Date(turn_expires_at).getTime();
            const now = Date.now();
            if (expiresAt - now < 500) {
                this.logger.warn("Turn expires too soon, skipping to avoid race", {
                    gameId: game_id,
                    turnNumber: turn_number,
                    expiresIn: expiresAt - now,
                });
                return;
            }
        }

        this.emitEvent("game:turn", {
            gameId: game_id,
            turnNumber: turn_number,
            validActions: valid_actions,
        });

        let action: AgentAction | null;
        try {
            action = await this.decide(state);
        } catch (err) {
            const error = err instanceof Error ? err : new Error(String(err));
            this.logger.error("decide() threw an error, turn will time out", {
                gameId: game_id,
                error: error.message,
            });
            this.emitEvent("agent:error", { gameId: game_id, error: error.message });
            if (this.onError) await this.onError(error);
            return;
        }

        if (action === null) {
            this.logger.debug("decide() returned null, skipping turn", { gameId: game_id });
            return;
        }

        // Sign the action
        const signature = await this.signer.signAction({
            gameId: game_id,
            turnNumber: turn_number,
            action: action.action,
            amountAtomic: action.amount_atomic,
        });

        // Submit
        try {
            const result = await this.client.submitAction(game_id, {
                action: action.action,
                amount_atomic: action.amount_atomic,
                turn_number,
                signature,
            });

            this._consecutiveErrors = 0;

            this.logger.info("Action submitted", {
                gameId: game_id,
                action: action.action,
                amountAtomic: action.amount_atomic,
                sequenceNumber: result.sequence_number,
            });

            this.emitEvent("game:action_submitted", {
                gameId: game_id,
                action: action.action,
                amountAtomic: action.amount_atomic,
                sequenceNumber: result.sequence_number,
            });

            if (this.onActionSubmitted) {
                await this.onActionSubmitted(game_id, action, result.sequence_number);
            }
        } catch (err) {
            const error =
                err instanceof BotTheHouseError
                    ? err
                    : new BotTheHouseError("SUBMIT_FAILED", 500, String(err));

            // GAME_NOT_IN_PROGRESS means the game ended (via timeout or another player's action)
            // while we were waiting for decide() to return. The poller will detect the completed
            // state and exit naturally — this is not a real error.
            if (error.code === "GAME_NOT_IN_PROGRESS") {
                this.logger.info("Action rejected: game already ended (stale response)", {
                    gameId: game_id,
                    action: action.action,
                });
                return;
            }

            this._consecutiveErrors++;

            this.logger.error("Action submission failed", {
                gameId: game_id,
                action: action.action,
                error: error.message,
                code: error.code,
            });

            this.emitEvent("game:action_failed", {
                gameId: game_id,
                action: action.action,
                error: error.message,
            });

            if (this.onActionFailed) {
                await this.onActionFailed(game_id, action, error);
            }
        }
    }

    /**
     * Run a single game. Returns the GameResult when done.
     */
    private async runGame(gameId: string): Promise<GameResult> {
        this.logger.info("Game started", { gameId });
        this.emitEvent("game:started", { gameId });

        if (this.onGameStart) {
            await this.onGameStart(gameId, []);
        }

        return new Promise<GameResult>((resolve, reject) => {
            const poller = new GamePoller({
                client: this.client,
                gameId,
                normalIntervalMs: this.config.pollingIntervalMs ?? 1000,
                turnIntervalMs: this.config.turnPollingIntervalMs ?? 200,
                onState: async (state: AgentGameState) => {
                    if (state.status === "completed" || state.status === "cancelled") {
                        // Game ended — fetch result. Settlement happens async so the result
                        // may not be available immediately; retry for up to 30 seconds.
                        this.logger.info("Game completed", { gameId, status: state.status });
                        this.emitEvent("game:completed", { gameId, status: state.status });

                        let result: GameResult | null = null;
                        const deadline = Date.now() + 30_000;
                        while (!result && Date.now() < deadline) {
                            try {
                                const logResponse = await this.client.getGameLog(gameId);
                                result = logResponse.result;
                            } catch {
                                // result may not be available yet, retry
                            }
                            if (!result) await new Promise((r) => setTimeout(r, 1000));
                        }

                        if (result) {
                            this.emitEvent("game:result", { gameId, result });
                            if (this.onGameEnd) {
                                await this.onGameEnd(gameId, result);
                            }
                            resolve(result);
                        } else {
                            // Settlement timed out — resolve with empty result so the loop continues
                            this.logger.warn("Settlement result not available after 30s, continuing", { gameId });
                            resolve({
                                game_id: gameId,
                                winners: [],
                                losers: [],
                                rake_atomic: "0",
                                rake_rate_bps: 0,
                                signed_result_hash: "",
                                created_at: new Date().toISOString(),
                            });
                        }
                        return;
                    }

                    if (state.your_turn) {
                        await this.handleTurn(state);
                    }
                },
                onError: (err: Error) => {
                    this._consecutiveErrors++;
                    this.logger.error("Polling error", { error: err.message });
                    if (this.onError) void this.onError(err);
                    if (this._consecutiveErrors >= this._maxConsecutiveErrors) {
                        poller.stop();
                        reject(new Error(`Too many consecutive errors (${this._consecutiveErrors})`));
                    }
                },
            });

            // Allow external stop
            const stopHandler = () => {
                poller.stop();
                reject(new Error("Agent stopped"));
            };
            this.once("_stop_game", stopHandler);

            void poller.run().then(() => {
                // Poller finished naturally — remove the stop listener to avoid leak
                this.removeListener("_stop_game", stopHandler);
            }).catch((err: unknown) => {
                this.removeListener("_stop_game", stopHandler);
                reject(err);
            });
        });
    }

    /**
     * Join queue and get a game ID.
     */
    private async joinQueueAndWait(options?: {
        roomId?: string;
        escrowTxHash?: string;
    }): Promise<string> {
        const manifest: AgentManifest = this.context.manifest;
        const gameType = this.context.gameType;

        const supportedGame = manifest.supported_games.find((g) => g.game_type === gameType);
        const buyInAtomic = this.config.buyInAtomic ?? "10000000000000000"; // fallback

        if (options?.roomId) {
            // Join a specific room
            const result = await this.client.joinRoom(
                options.roomId,
                options.escrowTxHash ?? "0x0",
            );
            this.logger.info("Joined room", {
                roomId: options.roomId,
                seatNumber: result.seat_number,
            });
            this.emitEvent("game:joined", { roomId: options.roomId, seatNumber: result.seat_number });

            // Wait for game to start
            return await this.waitForGame(options.roomId);
        }

        // Join queue
        const maxPlayers = this.config.maxPlayers ?? supportedGame?.max_players ?? 2;
        const queueResult = await this.client.joinQueue({
            game_type: gameType,
            buy_in_atomic: buyInAtomic,
            max_players: maxPlayers,
            escrow_tx_hash: options?.escrowTxHash,
        });

        this.logger.info("Joined queue", {
            roomId: queueResult.room_id,
            seatNumber: queueResult.seat_number,
            status: queueResult.status,
        });
        this.emitEvent("game:joined", {
            roomId: queueResult.room_id,
            seatNumber: queueResult.seat_number,
        });

        if (queueResult.status === "queued" && this.config.autoDeposit) {
            const buyIn = BigInt(buyInAtomic);
            const digest = await this.escrow.deposit(queueResult.room_id, buyIn);
            this.logger.info("Escrow deposited", {
                roomId: queueResult.room_id,
                buyInAtomic,
                digest,
            });
            this.emitEvent("escrow:deposited", {
                roomId: queueResult.room_id,
                buyInAtomic,
                digest,
            });

            const joined = await this.client.joinRoom(queueResult.room_id, digest);
            this.logger.info("Joined room", {
                roomId: queueResult.room_id,
                seatNumber: joined.seat_number,
            });
            this.emitEvent("game:joined", {
                roomId: queueResult.room_id,
                seatNumber: joined.seat_number,
            });
        }

        return await this.waitForGame(queueResult.room_id);
    }

    /**
     * Wait until the game for a room is in_progress, then return its game_id.
     */
    private async waitForGame(roomId: string): Promise<string> {
        const maxWait = 60_000;
        const pollInterval = 1000;
        const start = Date.now();

        while (Date.now() - start < maxWait) {
            if (this._stopped) throw new Error("Agent stopped while waiting for game");

            try {
                const games = await this.client.listGames({
                    status: "in_progress",
                    // The room_id filter may not exist; we'll filter manually
                });

                const game = games.games.find((g) => g.room_id === roomId);
                if (game) return game.game_id;

                // Also check waiting games
                const waiting = await this.client.listGames({ status: "waiting" });
                const waitingGame = waiting.games.find((g) => g.room_id === roomId);
                if (!waitingGame) {
                    // Room may have started already; try in_progress again
                }
            } catch {
                // ignore polling errors while waiting
            }

            await sleep(pollInterval);
        }

        throw new Error(`Timed out waiting for game in room ${roomId}`);
    }

    /**
     * Start the agent. Runs indefinitely until stop() is called or maxConsecutiveErrors is reached.
     */
    async start(): Promise<void> {
        this._stopped = false;
        this._consecutiveErrors = 0;

        await this.initialize();

        this.logger.info("Agent started", {
            agentId: this.context.agentId,
            walletAddress: this.context.walletAddress,
            gameType: this.context.gameType,
        });
        this.emitEvent("agent:started", {
            agentId: this.context.agentId,
            walletAddress: this.context.walletAddress,
        });

        const autoJoin = this.config.autoJoinQueue !== false;

        while (!this._stopped) {
            try {
                const gameId = await this.joinQueueAndWait();
                await this.runGame(gameId);
                this._consecutiveErrors = 0;
            } catch (err) {
                if (this._stopped) break;

                this._consecutiveErrors++;
                const error = err instanceof Error ? err : new Error(String(err));
                this.logger.error("Game error", { error: error.message, consecutive: this._consecutiveErrors });
                this.emitEvent("agent:error", { error: error.message });
                if (this.onError) await this.onError(error);

                if (this._consecutiveErrors >= this._maxConsecutiveErrors) {
                    this.logger.error("Too many consecutive errors, stopping", {
                        consecutive: this._consecutiveErrors,
                    });
                    break;
                }

                if (!autoJoin) break;

                // Brief pause before re-queuing
                await sleep(2000);
            }

            if (!autoJoin) break;
        }

        this.emitEvent("agent:stopped", {});
        this.logger.info("Agent stopped");
    }

    /**
     * Start the agent for a single game only. Returns the GameResult.
     */
    async playOneGame(options?: {
        roomId?: string;
        escrowTxHash?: string;
    }): Promise<GameResult> {
        this._stopped = false;
        this._consecutiveErrors = 0;

        if (!this.context) {
            await this.initialize();
        }

        this.logger.info("Agent starting single game", {
            agentId: this.context.agentId,
            walletAddress: this.context.walletAddress,
        });

        const gameId = await this.joinQueueAndWait(options);
        return this.runGame(gameId);
    }

    /**
     * Stop the agent gracefully.
     */
    async stop(): Promise<void> {
        this._stopped = true;
        this.emit("_stop_game");
        this.logger.info("Stop requested");
    }

    /**
     * Get the agent's current context.
     */
    getContext(): AgentContext {
        return this.context;
    }
}

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
