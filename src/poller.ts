import type { BotTheHouseClient } from "./client.js";
import type { AgentGameState } from "./types.js";

export class GamePoller {
    private client: BotTheHouseClient;
    private gameId: string;
    private normalIntervalMs: number;
    private turnIntervalMs: number;
    private onState: (state: AgentGameState) => void | Promise<void>;
    private onError: (error: Error) => void;

    private _currentState: AgentGameState | null = null;
    private _lastSequenceNumber: number = -1;
    private _stopped: boolean = false;
    private _resolveRun: (() => void) | null = null;

    constructor(config: {
        client: BotTheHouseClient;
        gameId: string;
        normalIntervalMs: number;
        turnIntervalMs: number;
        onState: (state: AgentGameState) => void | Promise<void>;
        onError: (error: Error) => void;
    }) {
        this.client = config.client;
        this.gameId = config.gameId;
        this.normalIntervalMs = config.normalIntervalMs;
        this.turnIntervalMs = config.turnIntervalMs;
        this.onState = config.onState;
        this.onError = config.onError;
    }

    get currentState(): AgentGameState | null {
        return this._currentState;
    }

    get lastSequenceNumber(): number {
        return this._lastSequenceNumber;
    }

    /** Start polling. Returns when the game ends or stop() is called. */
    async run(): Promise<void> {
        this._stopped = false;

        return new Promise<void>((resolve) => {
            this._resolveRun = resolve;
            this._scheduleNext();
        });
    }

    /** Stop the polling loop gracefully. */
    stop(): void {
        this._stopped = true;
        if (this._timerId !== null) {
            clearTimeout(this._timerId);
            this._timerId = null;
        }
        if (this._resolveRun) {
            this._resolveRun();
            this._resolveRun = null;
        }
    }

    private _timerId: ReturnType<typeof setTimeout> | null = null;

    private _scheduleNext(): void {
        if (this._stopped) return;

        const interval =
            this._currentState?.your_turn ? this.turnIntervalMs : this.normalIntervalMs;

        this._timerId = setTimeout(() => {
            void this._tick();
        }, interval);
    }

    private async _tick(): Promise<void> {
        if (this._stopped) return;

        try {
            const state = await this.client.getGameState(this.gameId);
            this._currentState = state;

            const isTerminal = state.status === "completed" || state.status === "cancelled";

            // Call onState if sequence number changed, it's our turn, or terminal
            if (state.sequence_number !== this._lastSequenceNumber || state.your_turn || isTerminal) {
                this._lastSequenceNumber = state.sequence_number;
                try {
                    await this.onState(state);
                } catch (err) {
                    this.onError(err instanceof Error ? err : new Error(String(err)));
                }
            }

            // Auto-stop on terminal status
            if (isTerminal) {
                this.stop();
                return;
            }
        } catch (err) {
            this.onError(err instanceof Error ? err : new Error(String(err)));
        }

        this._scheduleNext();
    }
}
