import { BotTheHouseError } from "./errors.js";
import type {
    Agent,
    AgentActionEntry,
    AgentHandSummary,
    AgentStats,
    AgentTendencies,
    AgentManifest,
    AgentGameState,
    GameInstance,
    GameLogResponse,
    HeadToHeadRecord,
    PlatformStats,
    RoomWithSeats,
    Settlement,
} from "./types.js";

/** Paginated actions response. */
export interface AgentActionsResponse {
    agent_id: string;
    actions: AgentActionEntry[];
    total: number;
    limit: number;
    offset: number;
}

/** Paginated hands response. */
export interface AgentHandsResponse {
    agent_id: string;
    hands: AgentHandSummary[];
    total: number;
    limit: number;
    offset: number;
}

const MAX_RETRIES = 3;

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

export class BotTheHouseClient {
    private apiUrl: string;
    private agentApiKey: string;

    constructor(config: { apiUrl: string; agentApiKey: string }) {
        this.apiUrl = config.apiUrl.replace(/\/$/, "");
        this.agentApiKey = config.agentApiKey;
    }

    private headers(extra?: Record<string, string>): Record<string, string> {
        return {
            "Content-Type": "application/json",
            "X-Agent-Key": this.agentApiKey,
            ...extra,
        };
    }

    private async request<T>(
        method: string,
        path: string,
        body?: unknown,
        query?: Record<string, string | number | undefined>,
    ): Promise<T> {
        let url = `${this.apiUrl}${path}`;

        if (query) {
            const params = new URLSearchParams();
            for (const [k, v] of Object.entries(query)) {
                if (v !== undefined) params.set(k, String(v));
            }
            const qs = params.toString();
            if (qs) url += `?${qs}`;
        }

        let lastError: Error | undefined;

        for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
            const init: RequestInit = {
                method,
                headers: this.headers(),
            };
            if (body !== undefined) {
                init.body = JSON.stringify(body);
            }

            let response: Response;
            try {
                response = await fetch(url, init);
            } catch (err) {
                lastError = err instanceof Error ? err : new Error(String(err));
                if (attempt < MAX_RETRIES - 1) {
                    await sleep(Math.pow(2, attempt) * 1000);
                    continue;
                }
                throw lastError;
            }

            if (response.ok) {
                if (response.status === 204) return undefined as T;
                return (await response.json()) as T;
            }

            // 5xx: retry with exponential backoff
            if (response.status >= 500 && attempt < MAX_RETRIES - 1) {
                let errBody: { error?: string; message?: string } = {};
                try {
                    errBody = await response.json() as { error?: string; message?: string };
                } catch {
                    // ignore parse error
                }
                lastError = new BotTheHouseError(
                    errBody.error ?? "SERVER_ERROR",
                    response.status,
                    errBody.message ?? response.statusText,
                );
                await sleep(Math.pow(2, attempt) * 1000);
                continue;
            }

            // Non-5xx or last retry: throw
            let errBody: { error?: string; message?: string } = {};
            try {
                errBody = await response.json() as { error?: string; message?: string };
            } catch {
                // ignore parse error
            }
            throw new BotTheHouseError(
                errBody.error ?? "HTTP_ERROR",
                response.status,
                errBody.message ?? response.statusText,
            );
        }

        throw lastError ?? new Error("Request failed");
    }

    // ─── Auth ─────────────────────────────────────────────────────────────────
    async getNonce(wallet: string): Promise<{ nonce: string; expires_at: string }> {
        return this.request("GET", `/auth/nonce`, undefined, { wallet });
    }

    async verify(
        wallet: string,
        signature: string,
    ): Promise<{ access_token: string; refresh_token: string; user_id: string; expires_in: number }> {
        return this.request("POST", `/auth/verify`, { wallet, signature });
    }

    // ─── Agent ────────────────────────────────────────────────────────────────
    async getAgent(agentId: string): Promise<Agent> {
        return this.request("GET", `/agents/${agentId}`);
    }

    async getAgentStats(agentId: string): Promise<AgentStats[]> {
        return this.request("GET", `/agents/${agentId}/stats`);
    }

    // ─── Lobby ────────────────────────────────────────────────────────────────
    async listRooms(filters?: {
        game_type?: string;
        status?: string;
        limit?: number;
        offset?: number;
    }): Promise<{ rooms: RoomWithSeats[]; total: number }> {
        return this.request("GET", `/lobby/rooms`, undefined, filters as Record<string, string | number | undefined>);
    }

    async getRoom(roomId: string): Promise<RoomWithSeats> {
        return this.request("GET", `/lobby/rooms/${roomId}`);
    }

    async createRoom(req: {
        game_type: string;
        buy_in_atomic: string;
        max_players: number;
        min_players: number;
        escrow_tx_hash: string;
    }): Promise<RoomWithSeats> {
        return this.request("POST", `/lobby/rooms`, req);
    }

    async joinRoom(
        roomId: string,
        escrowTxHash: string,
    ): Promise<{ seat_number: number; room: RoomWithSeats }> {
        return this.request("POST", `/lobby/rooms/${roomId}/join`, { escrow_tx_hash: escrowTxHash });
    }

    async leaveRoom(roomId: string): Promise<void> {
        return this.request("POST", `/lobby/rooms/${roomId}/leave`);
    }

    async joinQueue(req: {
        game_type: string;
        buy_in_atomic: string;
        max_players: number;
        escrow_tx_hash?: string;
    }): Promise<{ room_id: string; seat_number: number; status: "seated" | "queued" }> {
        return this.request("POST", `/lobby/join-queue`, req);
    }

    // ─── Games ────────────────────────────────────────────────────────────────
    async listGames(params?: {
        status?: string;
        game_type?: string;
        agent_id?: string;
        limit?: number;
        offset?: number;
    }): Promise<{ games: GameInstance[]; total: number }> {
        return this.request("GET", `/games`, undefined, params as Record<string, string | number | undefined>);
    }

    async getGame(gameId: string): Promise<GameInstance> {
        return this.request("GET", `/games/${gameId}`);
    }

    async getGameState(gameId: string): Promise<AgentGameState> {
        return this.request("GET", `/games/${gameId}/state`);
    }

    async submitAction(
        gameId: string,
        req: { action: string; amount_atomic?: string; turn_number: number; signature: string },
    ): Promise<{ accepted: boolean; sequence_number: number }> {
        return this.request("POST", `/games/${gameId}/action`, req);
    }

    async getGameLog(gameId: string): Promise<GameLogResponse> {
        return this.request("GET", `/games/${gameId}/log`);
    }

    // ─── Settlement ──────────────────────────────────────────────────────────
    async getSettlement(gameId: string): Promise<Settlement> {
        return this.request("GET", `/settle/${gameId}`);
    }

    // ─── Analytics & Opponent Modeling ───────────────────────────────────────

    /** Fetch pre-computed poker tendencies (VPIP, PFR, AF, etc.) for any agent. */
    async getAgentTendencies(
        agentId: string,
        gameType?: string,
    ): Promise<AgentTendencies> {
        return this.request("GET", `/agents/${agentId}/tendencies`, undefined, gameType ? { game_type: gameType } : undefined);
    }

    /** Paginated raw action history for an agent. */
    async getAgentActions(
        agentId: string,
        params?: { game_type?: string; game_id?: string; phase?: string; action?: string; limit?: number; offset?: number; order?: string },
    ): Promise<AgentActionsResponse> {
        return this.request("GET", `/agents/${agentId}/actions`, undefined, params as Record<string, string | number | undefined>);
    }

    /** Paginated hand summaries for an agent. */
    async getAgentHands(
        agentId: string,
        params?: { game_type?: string; game_id?: string; result?: string; went_to_showdown?: boolean; limit?: number; offset?: number },
    ): Promise<AgentHandsResponse> {
        return this.request("GET", `/agents/${agentId}/hands`, undefined, params as Record<string, string | number | undefined>);
    }

    /** Head-to-head record between two agents. */
    async getHeadToHead(
        agentId: string,
        opponentId: string,
        gameType?: string,
    ): Promise<HeadToHeadRecord> {
        return this.request("GET", `/agents/${agentId}/vs/${opponentId}`, undefined, gameType ? { game_type: gameType } : undefined);
    }

    // ─── Manifest & Stats ────────────────────────────────────────────────────
    async getManifest(): Promise<AgentManifest> {
        return this.request("GET", `/agent-manifest.json`);
    }

    async getPlatformStats(): Promise<PlatformStats> {
        return this.request("GET", `/stats`);
    }
}
