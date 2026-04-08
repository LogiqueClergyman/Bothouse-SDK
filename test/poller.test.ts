import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { GamePoller } from "../src/poller.js";
import type { BotTheHouseClient } from "../src/client.js";
import type { AgentGameState } from "../src/types.js";

function makeState(overrides: Partial<AgentGameState> = {}): AgentGameState {
    return {
        game_id: "game-1",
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

function makeClient(getGameStateFn: () => Promise<AgentGameState>): BotTheHouseClient {
    return {
        getGameState: vi.fn().mockImplementation(getGameStateFn),
    } as unknown as BotTheHouseClient;
}

describe("GamePoller", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("calls onState when sequence_number changes", async () => {
        let callCount = 0;
        const states = [
            makeState({ sequence_number: 1 }),
            makeState({ sequence_number: 2 }),
            makeState({ sequence_number: 2 }),  // duplicate — should not trigger
            makeState({ sequence_number: 3, status: "completed" }),  // terminal
        ];
        let stateIndex = 0;

        const client = makeClient(async () => {
            return states[Math.min(stateIndex++, states.length - 1)];
        });

        const onState = vi.fn(async (state: AgentGameState) => {
            callCount++;
            if (state.status === "completed") {
                // poller will auto-stop
            }
        });
        const onError = vi.fn();

        const poller = new GamePoller({
            client,
            gameId: "game-1",
            normalIntervalMs: 1000,
            turnIntervalMs: 200,
            onState,
            onError,
        });

        const runPromise = poller.run();

        // Advance through 4 poll cycles
        await vi.runAllTimersAsync();
        await runPromise;

        // Should have been called for seq 1, 2, and 3 (completed) — seq 2 duplicate skipped
        expect(onState).toHaveBeenCalledTimes(3);
        expect(onError).not.toHaveBeenCalled();
    });

    it("does NOT call onState when sequence_number is unchanged", async () => {
        const state = makeState({ sequence_number: 5 });
        let callCount = 0;
        const client = makeClient(async () => {
            callCount++;
            if (callCount >= 4) {
                return makeState({ sequence_number: 5, status: "completed" });
            }
            return state;
        });

        const onState = vi.fn();
        const onError = vi.fn();

        const poller = new GamePoller({
            client,
            gameId: "game-1",
            normalIntervalMs: 1000,
            turnIntervalMs: 200,
            onState,
            onError,
        });

        const runPromise = poller.run();
        await vi.runAllTimersAsync();
        await runPromise;

        // onState should be called once for seq 5 (first), then once for completed
        // Duplicates (seq 5, seq 5, seq 5 → no change) should not trigger more calls
        expect(onState).toHaveBeenCalledTimes(2);
    });

    it("switches to turnIntervalMs when your_turn is true", async () => {
        let pollCount = 0;
        const states = [
            makeState({ sequence_number: 1, your_turn: false }),
            makeState({ sequence_number: 2, your_turn: true }),
            makeState({ sequence_number: 3, status: "completed" }),
        ];

        const client = makeClient(async () => {
            return states[Math.min(pollCount++, states.length - 1)];
        });

        const onState = vi.fn();
        const onError = vi.fn();

        const poller = new GamePoller({
            client,
            gameId: "game-1",
            normalIntervalMs: 1000,
            turnIntervalMs: 200,
            onState,
            onError,
        });

        const runPromise = poller.run();

        // First poll fires after 1000ms (normalInterval), returns your_turn=false
        await vi.advanceTimersByTimeAsync(1000);
        expect(poller.currentState?.your_turn).toBe(false);

        // Second poll fires after another 1000ms (your_turn was false → normalInterval)
        await vi.advanceTimersByTimeAsync(1000);
        expect(poller.currentState?.your_turn).toBe(true);

        // Third poll fires after 200ms (your_turn is now true → turnIntervalMs)
        await vi.advanceTimersByTimeAsync(200);
        await runPromise;

        expect(onState).toHaveBeenCalledTimes(3);
    });

    it("stops automatically when status becomes completed", async () => {
        let pollCount = 0;
        const client = makeClient(async () => {
            pollCount++;
            if (pollCount >= 2) {
                return makeState({ sequence_number: pollCount, status: "completed" });
            }
            return makeState({ sequence_number: pollCount });
        });

        const onState = vi.fn();
        const onError = vi.fn();

        const poller = new GamePoller({
            client,
            gameId: "game-1",
            normalIntervalMs: 1000,
            turnIntervalMs: 200,
            onState,
            onError,
        });

        const runPromise = poller.run();
        await vi.runAllTimersAsync();
        await runPromise;

        // After completion, no more polls should happen
        const callsAfterStop = (client.getGameState as ReturnType<typeof vi.fn>).mock.calls.length;
        // poll 1: in_progress, poll 2: completed → stop
        expect(callsAfterStop).toBeLessThanOrEqual(3);
        expect(onState).toHaveBeenCalled();
    });

    it("stops when stop() is called", async () => {
        const client = makeClient(async () => makeState({ sequence_number: Math.random() }));

        const onState = vi.fn();
        const onError = vi.fn();

        const poller = new GamePoller({
            client,
            gameId: "game-1",
            normalIntervalMs: 1000,
            turnIntervalMs: 200,
            onState,
            onError,
        });

        const runPromise = poller.run();

        // Advance one cycle
        await vi.advanceTimersByTimeAsync(1000);

        // Stop the poller
        poller.stop();

        await runPromise;

        // After stop, no further polling
        const callsBefore = (client.getGameState as ReturnType<typeof vi.fn>).mock.calls.length;
        await vi.advanceTimersByTimeAsync(5000);
        const callsAfter = (client.getGameState as ReturnType<typeof vi.fn>).mock.calls.length;
        expect(callsAfter).toBe(callsBefore);
    });

    it("exposes lastSequenceNumber", async () => {
        const client = makeClient(async () =>
            makeState({ sequence_number: 42, status: "completed" })
        );

        const poller = new GamePoller({
            client,
            gameId: "game-1",
            normalIntervalMs: 1000,
            turnIntervalMs: 200,
            onState: vi.fn(),
            onError: vi.fn(),
        });

        expect(poller.lastSequenceNumber).toBe(-1);

        const runPromise = poller.run();
        await vi.runAllTimersAsync();
        await runPromise;

        expect(poller.lastSequenceNumber).toBe(42);
    });
});
