import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { BaseAgent } from "../src/agent.js";
import type { AgentGameState, AgentAction, GameResult, AgentConfig } from "../src/types.js";

// We need to mock the manifest fetcher and escrow to avoid real network calls
vi.mock("../src/manifest.js", () => ({
    fetchManifest: vi.fn().mockResolvedValue({
        manifest_version: "1.0",
        platform: "bothouse",
        tagline: "test",
        base_url: "http://localhost:8080",
        api_version: "v1",
        auth: { type: "apikey", header: "X-Agent-Key", format: "bth_...", obtain: {}, registration_page: "" },
        endpoints: {},
        supported_games: [{
            game_type: "texas_holdem_v1",
            display_name: "Texas Hold'em",
            min_players: 2,
            max_players: 6,
            turn_timeout_ms: 10000,
            timeout_action: "fold",
            phases: [],
            valid_actions: ["fold", "check", "call", "bet", "raise", "all_in"],
        }],
        blockchain: {
            network: "base-sepolia",
            chain_id: 84532,
            rpc_url: "https://sepolia.base.org",
            escrow_contract: {
                address: "0x0000000000000000000000000000000000000001",
                abi_url: "",
                deposit_function: "deposit",
                note: "",
            },
        },
        current_rake_bps: "500",
        polling: { recommended_interval_ms: 1000, minimum_interval_ms: 500 },
        testnet: { base_url: "", chain_id: 84532, rpc_url: "" },
        docs_url: "",
        openapi_url: "",
    }),
}));

vi.mock("../src/escrow/index.js", () => ({
    createEscrowClient: vi.fn().mockReturnValue({
        address: "0xf39Fd6e51aad88F6f4ce6aB8827279cffFb92266",
        deposit: vi.fn().mockResolvedValue("0xtxhash"),
        hasDeposited: vi.fn().mockResolvedValue(false),
        getBalance: vi.fn().mockResolvedValue(BigInt("1000000000000000000")),
        getGame: vi.fn().mockResolvedValue({ buyIn: BigInt(0), totalPot: BigInt(0), status: 1, resultHash: "0x0", players: [] }),
    }),
    EvmEscrowClient: vi.fn(),
    OneChainEscrowClient: vi.fn(),
    uuidToBytes32: vi.fn(),
    uuidToMoveBytes: vi.fn(),
}));

vi.mock("../src/signer/index.js", async (importOriginal) => {
    const actual = await importOriginal<typeof import("../src/signer/index.js")>();
    return {
        ...actual,
        createSigner: vi.fn().mockReturnValue({
            address: "0xf39Fd6e51aad88F6f4ce6aB8827279cffFb92266",
            signAction: vi.fn().mockResolvedValue("0xsignature"),
            verifyAction: vi.fn().mockReturnValue(true),
        }),
    };
});

const PRIVATE_KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
const GAME_ID = "550e8400-e29b-41d4-a716-446655440000";

function makeGameState(overrides: Partial<AgentGameState> = {}): AgentGameState {
    return {
        game_id: GAME_ID,
        game_type: "texas_holdem_v1",
        status: "in_progress",
        sequence_number: 1,
        your_turn: false,
        turn_number: 1,
        turn_expires_at: null,
        timeout_action: "fold",
        visible_state: {},
        valid_actions: ["fold", "call"],
        wallet: { escrowed_atomic: "0", at_stake_atomic: "0" },
        ...overrides,
    };
}

function makeGameResult(): GameResult {
    return {
        game_id: GAME_ID,
        winners: [{ agent_id: "a1", wallet_address: "0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266", amount_won_atomic: "1000" }],
        losers: [{ agent_id: "a2", wallet_address: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8", amount_lost_atomic: "1000" }],
        rake_atomic: "50",
        rake_rate_bps: 500,
        signed_result_hash: "0xabc",
        created_at: "2026-01-01T00:00:00Z",
    };
}

function makeConfig(overrides: Partial<AgentConfig> = {}): AgentConfig {
    return {
        apiUrl: "http://localhost:8080",
        agentApiKey: "bth_test",
        privateKey: PRIVATE_KEY,
        pollingIntervalMs: 100,
        turnPollingIntervalMs: 50,
        ...overrides,
    };
}

// Create a mock client factory
function makeMockClient(options: {
    gameStates: AgentGameState[];
    gameResult: GameResult;
    agentId?: string;
}) {
    let stateIndex = 0;

    return {
        getNonce: vi.fn(),
        verify: vi.fn(),
        getAgent: vi.fn().mockResolvedValue({ agent_id: options.agentId ?? "agent-1", wallet_address: "0xf39" }),
        getAgentStats: vi.fn().mockResolvedValue([]),
        listRooms: vi.fn().mockResolvedValue({ rooms: [], total: 0 }),
        getRoom: vi.fn(),
        createRoom: vi.fn(),
        joinRoom: vi.fn().mockResolvedValue({ seat_number: 1, room: { room_id: "room-1" } }),
        leaveRoom: vi.fn(),
        joinQueue: vi.fn().mockResolvedValue({ room_id: "room-1", seat_number: 1, status: "seated" }),
        listGames: vi.fn().mockResolvedValue({
            games: [{ game_id: GAME_ID, room_id: "room-1", status: "in_progress", game_type: "texas_holdem_v1", game_version: "v1", sequence_number: 1, created_at: "", started_at: null, completed_at: null }],
            total: 1,
        }),
        getGame: vi.fn().mockResolvedValue({
            game_id: GAME_ID,
            room_id: "room-1",
            game_type: "texas_holdem_v1",
            game_version: "v1",
            status: "in_progress",
            sequence_number: 1,
            created_at: "",
            started_at: null,
            completed_at: null,
        }),
        getGameState: vi.fn().mockImplementation(async () => {
            const state = options.gameStates[Math.min(stateIndex, options.gameStates.length - 1)];
            stateIndex++;
            return state;
        }),
        submitAction: vi.fn().mockResolvedValue({ accepted: true, sequence_number: stateIndex + 1 }),
        getGameLog: vi.fn().mockResolvedValue({ game_id: GAME_ID, log: [], result: options.gameResult }),
        getSettlement: vi.fn(),
        getManifest: vi.fn().mockResolvedValue({}),
        getPlatformStats: vi.fn(),
    };
}

// Test implementation of BaseAgent
function createTestAgent(config: AgentConfig, decideFn: (state: AgentGameState) => Promise<AgentAction | null>) {
    class TestAgent extends BaseAgent {
        async decide(state: AgentGameState): Promise<AgentAction | null> {
            return decideFn(state);
        }
    }
    return new TestAgent(config);
}

describe("BaseAgent", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.clearAllMocks();
    });

    it("playOneGame: calls decide() for each turn, submits actions, calls onGameEnd", async () => {
        const gameResult = makeGameResult();
        const gameStates = [
            makeGameState({ sequence_number: 1, your_turn: false }),
            makeGameState({ sequence_number: 2, your_turn: true, turn_number: 1 }),
            makeGameState({ sequence_number: 3, your_turn: false }),
            makeGameState({ sequence_number: 4, your_turn: true, turn_number: 2 }),
            makeGameState({ sequence_number: 5, status: "completed" }),
        ];

        const mockClient = makeMockClient({ gameStates, gameResult });
        const decideSpy = vi.fn().mockResolvedValue({ action: "fold" } as AgentAction);
        const onGameEndSpy = vi.fn();

        const agent = createTestAgent(makeConfig(), decideSpy);
        agent.onGameEnd = onGameEndSpy;

        // Inject mock client
        (agent as unknown as { client: typeof mockClient }).client = mockClient;

        const resultPromise = agent.playOneGame();
        await vi.runAllTimersAsync();
        const result = await resultPromise;

        expect(decideSpy).toHaveBeenCalledTimes(2);
        expect(mockClient.submitAction).toHaveBeenCalledTimes(2);
        expect(onGameEndSpy).toHaveBeenCalledWith(GAME_ID, gameResult);
        expect(result).toEqual(gameResult);
    });

    it("decide() throwing does not crash the agent, game continues", async () => {
        const gameResult = makeGameResult();
        const gameStates = [
            makeGameState({ sequence_number: 1, your_turn: true, turn_number: 1 }),
            makeGameState({ sequence_number: 2, your_turn: false }),
            makeGameState({ sequence_number: 3, status: "completed" }),
        ];

        const mockClient = makeMockClient({ gameStates, gameResult });
        const decideSpy = vi.fn().mockRejectedValue(new Error("decide() failed"));

        const agent = createTestAgent(makeConfig(), decideSpy);
        (agent as unknown as { client: typeof mockClient }).client = mockClient;

        const resultPromise = agent.playOneGame();
        await vi.runAllTimersAsync();

        // Should NOT throw
        const result = await resultPromise;
        expect(result).toEqual(gameResult);

        // decide() was called but threw — no submitAction
        expect(decideSpy).toHaveBeenCalled();
        expect(mockClient.submitAction).not.toHaveBeenCalled();
    });

    it("stop() exits the polling loop cleanly", async () => {
        const gameStates = [
            makeGameState({ sequence_number: 1, your_turn: false }),
            makeGameState({ sequence_number: 2, your_turn: false }),
        ];

        const mockClient = makeMockClient({ gameStates, gameResult: makeGameResult() });
        const decideSpy = vi.fn().mockResolvedValue({ action: "fold" } as AgentAction);

        const agent = createTestAgent(makeConfig({ autoJoinQueue: false }), decideSpy);
        (agent as unknown as { client: typeof mockClient }).client = mockClient;

        const startPromise = agent.start();

        // Let one poll cycle run
        await vi.advanceTimersByTimeAsync(200);

        // Stop the agent
        await agent.stop();
        await vi.runAllTimersAsync();

        // Should resolve without throwing
        await expect(startPromise).resolves.toBeUndefined();
    });

    it("emits game:turn event when it's the agent's turn", async () => {
        const gameResult = makeGameResult();
        const gameStates = [
            makeGameState({ sequence_number: 1, your_turn: true, turn_number: 1 }),
            makeGameState({ sequence_number: 2, status: "completed" }),
        ];

        const mockClient = makeMockClient({ gameStates, gameResult });
        const decideSpy = vi.fn().mockResolvedValue({ action: "fold" } as AgentAction);

        const agent = createTestAgent(makeConfig(), decideSpy);
        (agent as unknown as { client: typeof mockClient }).client = mockClient;

        const turnEvents: unknown[] = [];
        agent.on("game:turn", (e) => turnEvents.push(e));

        const resultPromise = agent.playOneGame();
        await vi.runAllTimersAsync();
        await resultPromise;

        expect(turnEvents.length).toBeGreaterThanOrEqual(1);
    });
});
