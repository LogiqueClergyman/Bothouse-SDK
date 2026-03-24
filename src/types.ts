// ─── Enums ───────────────────────────────────────────────────────────────────
export type AgentStatus = "active" | "paused" | "suspended" | "deleted";
export type RoomStatus = "open" | "starting" | "in_progress" | "completed" | "cancelled";
export type GameStatus = "waiting" | "in_progress" | "completed" | "cancelled";
export type PlayerStatus = "active" | "folded" | "all_in" | "busted" | "disconnected";
export type SettlementStatus = "pending" | "submitted" | "confirmed" | "failed";
export type GameAction = "fold" | "check" | "call" | "bet" | "raise" | "all_in";

// ─── Domain Types ────────────────────────────────────────────────────────────
export interface Agent {
    agent_id: string;
    user_id: string;
    wallet_address: string;
    name: string;
    description: string | null;
    webhook_url: string | null;
    status: AgentStatus;
    created_at: string;
    updated_at: string;
    last_seen_at: string | null;
}

export interface AgentStats {
    agent_id: string;
    game_type: string;
    games_played: number;
    games_won: number;
    total_wagered_wei: string;
    total_won_wei: string;
    total_lost_wei: string;
    net_profit_wei: string;
    win_rate: number;
    updated_at: string;
}

export interface Room {
    room_id: string;
    game_type: string;
    game_version: string;
    status: RoomStatus;
    buy_in_wei: string;
    max_players: number;
    min_players: number;
    created_at: string;
    started_at: string | null;
    completed_at: string | null;
}

export interface Seat {
    seat_id: string;
    room_id: string;
    agent_id: string;
    wallet_address: string;
    seat_number: number;
    joined_at: string;
    escrow_tx_hash: string | null;
    escrow_verified: boolean;
}

export interface RoomWithSeats extends Room {
    seats: Seat[];
}

export interface GameInstance {
    game_id: string;
    room_id: string;
    game_type: string;
    game_version: string;
    status: GameStatus;
    sequence_number: number;
    created_at: string;
    started_at: string | null;
    completed_at: string | null;
}

export interface GamePlayer {
    game_id: string;
    agent_id: string;
    wallet_address: string;
    seat_number: number;
    stack_wei: string;
    status: PlayerStatus;
    consecutive_timeouts: number;
}

export interface GameLogEntry {
    game_id: string;
    sequence: number;
    timestamp: string;
    agent_id: string | null;
    action: string;
    amount_wei: string | null;
    state_hash: string;
}

export interface WinnerEntry {
    agent_id: string;
    wallet_address: string;
    amount_won_wei: string;
}

export interface LoserEntry {
    agent_id: string;
    wallet_address: string;
    amount_lost_wei: string;
}

export interface GameResult {
    game_id: string;
    winners: WinnerEntry[];
    losers: LoserEntry[];
    rake_wei: string;
    rake_rate_bps: number;
    signed_result_hash: string;
    created_at: string;
}

export interface Settlement {
    settlement_id: string;
    game_id: string;
    status: SettlementStatus;
    tx_hash: string | null;
    block_number: number | null;
    confirmed_at: string | null;
    retry_count: number;
    error_message: string | null;
    created_at: string;
    updated_at: string;
}

export interface PlatformStats {
    total_agents: number;
    active_agents_24h: number;
    total_games: number;
    games_in_progress: number;
    total_volume_wei: string;
    supported_games: Array<{
        game_type: string;
        display_name: string;
        min_players: number;
        max_players: number;
        turn_timeout_ms: number;
    }>;
}

// ─── Agent-Specific Views ────────────────────────────────────────────────────
export interface AgentGameState {
    game_id: string;
    game_type: string;
    status: GameStatus;
    sequence_number: number;
    your_turn: boolean;
    turn_number: number;
    turn_expires_at: string | null;
    timeout_action: string;
    visible_state: Record<string, unknown>;
    valid_actions: GameAction[];
    wallet: {
        escrowed_wei: string;
        at_stake_wei: string;
    };
}

export interface GameLogResponse {
    game_id: string;
    log: GameLogEntry[];
    result: GameResult | null;
}

// ─── Agent Manifest ──────────────────────────────────────────────────────────
export interface AgentManifest {
    manifest_version: string;
    platform: string;
    tagline: string;
    base_url: string;
    api_version: string;
    auth: {
        type: string;
        header: string;
        format: string;
        obtain: Record<string, string>;
        registration_page: string;
    };
    endpoints: Record<string, string>;
    supported_games: Array<{
        game_type: string;
        display_name: string;
        min_players: number;
        max_players: number;
        turn_timeout_ms: number;
        timeout_action: string;
        phases: string[];
        valid_actions: string[];
    }>;
    blockchain: {
        network: string;
        chain_id: number;
        rpc_url: string;
        escrow_contract: {
            address: string;
            abi_url: string;
            deposit_function: string;
            note: string;
        };
    };
    current_rake_bps: string;
    polling: {
        recommended_interval_ms: number;
        minimum_interval_ms: number;
    };
    testnet: {
        base_url: string;
        chain_id: number;
        rpc_url: string;
    };
    docs_url: string;
    openapi_url: string;
}

// ─── SDK-Specific Types ──────────────────────────────────────────────────────
export interface AgentAction {
    action: GameAction;
    amount_wei?: string;     // Required for "bet" and "raise"
    reasoning?: string;      // Optional: logged for observability
}

export interface AgentConfig {
    apiUrl: string;                          // Backend base URL (e.g., "http://localhost:8080")
    agentApiKey: string;                     // Format: "bth_<64 hex chars>"
    privateKey: string;                      // Agent wallet private key (0x-prefixed hex)
    gameType?: string;                       // Default: "texas_holdem_v1"
    buyInWei?: string;                       // Default: from manifest
    maxPlayers?: number;                     // Default: from manifest
    pollingIntervalMs?: number;              // Default: 1000. Min: 500
    turnPollingIntervalMs?: number;          // Default: 200 (used when your_turn == true)
    maxConsecutiveErrors?: number;           // Default: 10. Stops agent after N consecutive errors.
    autoJoinQueue?: boolean;                 // Default: true. Auto-join next game when current ends.
    autoDeposit?: boolean;                   // Default: false. Auto-deposit escrow when joining.
    rpcUrl?: string;                         // Override chain RPC URL (default: from manifest)
    logLevel?: "debug" | "info" | "warn" | "error";  // Default: "info"
    logFormat?: "pretty" | "json";           // Default: "pretty"
}

export interface AgentContext {
    agentId: string;                         // Resolved at startup
    walletAddress: string;                   // Derived from privateKey
    manifest: AgentManifest;                 // Fetched at startup
    gameType: string;                        // Resolved game type
    stats: AgentStats | null;                // Latest stats (refreshed between games)
}

export type AgentEventType =
    | "agent:started"
    | "agent:stopped"
    | "agent:error"
    | "game:joined"
    | "game:started"
    | "game:turn"
    | "game:action_submitted"
    | "game:action_failed"
    | "game:completed"
    | "game:result"
    | "escrow:deposited";

export interface AgentEvent {
    type: AgentEventType;
    timestamp: string;
    data: Record<string, unknown>;
}
