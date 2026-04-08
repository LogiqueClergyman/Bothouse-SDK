import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { BotTheHouseClient } from "../src/client.js";
import { BotTheHouseError } from "../src/errors.js";

const API_URL = "http://localhost:8080";
const AGENT_KEY = "bth_test_key";

function makeClient() {
    return new BotTheHouseClient({ apiUrl: API_URL, agentApiKey: AGENT_KEY });
}

function mockFetch(response: { status: number; body: unknown }) {
    return vi.fn().mockResolvedValue({
        ok: response.status >= 200 && response.status < 300,
        status: response.status,
        statusText: "OK",
        json: async () => response.body,
    });
}

describe("BotTheHouseClient", () => {
    beforeEach(() => {
        vi.stubGlobal("fetch", vi.fn());
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    describe("getNonce", () => {
        it("sends GET /auth/nonce with wallet query param", async () => {
            const body = { nonce: "abc123", expires_at: "2026-01-01T00:00:00Z" };
            vi.stubGlobal("fetch", mockFetch({ status: 200, body }));

            const client = makeClient();
            const result = await client.getNonce("0x123");

            expect(fetch).toHaveBeenCalledOnce();
            const [url, init] = (fetch as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
            expect(url).toContain("/auth/nonce");
            expect(url).toContain("wallet=0x123");
            expect(init.method).toBe("GET");
            expect((init.headers as Record<string, string>)["X-Agent-Key"]).toBe(AGENT_KEY);
            expect(result).toEqual(body);
        });
    });

    describe("verify", () => {
        it("sends POST /auth/verify with body", async () => {
            const body = { access_token: "tok", refresh_token: "ref", user_id: "u1", expires_in: 3600 };
            vi.stubGlobal("fetch", mockFetch({ status: 200, body }));

            const client = makeClient();
            const result = await client.verify("0x123", "0xsig");

            const [url, init] = (fetch as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
            expect(url).toContain("/auth/verify");
            expect(init.method).toBe("POST");
            expect(JSON.parse(init.body as string)).toEqual({ wallet: "0x123", signature: "0xsig" });
            expect(result).toEqual(body);
        });
    });

    describe("getGameState", () => {
        it("sends GET /games/:gameId/state", async () => {
            const body = {
                game_id: "game-1",
                game_type: "texas_holdem_v1",
                status: "in_progress",
                sequence_number: 5,
                your_turn: true,
                turn_number: 3,
                turn_expires_at: null,
                timeout_action: "fold",
                visible_state: {},
                valid_actions: ["fold", "call"],
                wallet: { escrowed_atomic: "0", at_stake_atomic: "0" },
            };
            vi.stubGlobal("fetch", mockFetch({ status: 200, body }));

            const client = makeClient();
            const result = await client.getGameState("game-1");

            const [url, init] = (fetch as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
            expect(url).toBe(`${API_URL}/games/game-1/state`);
            expect(init.method).toBe("GET");
            expect((init.headers as Record<string, string>)["X-Agent-Key"]).toBe(AGENT_KEY);
            expect(result).toEqual(body);
        });
    });

    describe("submitAction", () => {
        it("sends POST /games/:gameId/action with body", async () => {
            const body = { accepted: true, sequence_number: 6 };
            vi.stubGlobal("fetch", mockFetch({ status: 200, body }));

            const client = makeClient();
            const result = await client.submitAction("game-1", {
                action: "fold",
                turn_number: 3,
                signature: "0xsig",
            });

            const [url, init] = (fetch as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
            expect(url).toBe(`${API_URL}/games/game-1/action`);
            expect(init.method).toBe("POST");
            expect(JSON.parse(init.body as string)).toMatchObject({
                action: "fold",
                turn_number: 3,
                signature: "0xsig",
            });
            expect(result).toEqual(body);
        });
    });

    describe("joinQueue", () => {
        it("sends POST /lobby/join-queue with body", async () => {
            const body = { room_id: "room-1", seat_number: 1, status: "seated" as const };
            vi.stubGlobal("fetch", mockFetch({ status: 200, body }));

            const client = makeClient();
            const result = await client.joinQueue({
                game_type: "texas_holdem_v1",
                buy_in_atomic: "1000000000000000",
                max_players: 2,
                escrow_tx_hash: "0xtx",
            });

            const [url, init] = (fetch as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
            expect(url).toBe(`${API_URL}/lobby/join-queue`);
            expect(init.method).toBe("POST");
            expect(JSON.parse(init.body as string)).toMatchObject({
                game_type: "texas_holdem_v1",
                buy_in_atomic: "1000000000000000",
                max_players: 2,
                escrow_tx_hash: "0xtx",
            });
            expect(result).toEqual(body);
        });
    });

    describe("getManifest", () => {
        it("sends GET /agent-manifest.json", async () => {
            const body = { manifest_version: "1.0", platform: "bothouse" };
            vi.stubGlobal("fetch", mockFetch({ status: 200, body }));

            const client = makeClient();
            await client.getManifest();

            const [url] = (fetch as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
            expect(url).toContain("/agent-manifest.json");
        });
    });

    describe("error handling", () => {
        it("throws BotTheHouseError on 403 with NOT_YOUR_TURN", async () => {
            vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
                ok: false,
                status: 403,
                statusText: "Forbidden",
                json: async () => ({ error: "NOT_YOUR_TURN", message: "It is not your turn" }),
            }));

            const client = makeClient();
            await expect(client.getGameState("game-1")).rejects.toMatchObject({
                code: "NOT_YOUR_TURN",
                status: 403,
                message: "It is not your turn",
            });
        });

        it("throws BotTheHouseError on 404", async () => {
            vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
                ok: false,
                status: 404,
                statusText: "Not Found",
                json: async () => ({ error: "NOT_FOUND", message: "Game not found" }),
            }));

            const client = makeClient();
            await expect(client.getGame("missing-game")).rejects.toBeInstanceOf(BotTheHouseError);
            await expect(client.getGame("missing-game")).rejects.toMatchObject({
                status: 404,
                code: "NOT_FOUND",
            });
        });

        it("retries on 500, succeeds on second attempt", async () => {
            const successBody = { game_id: "g1", status: "in_progress" };
            const fetchMock = vi.fn()
                .mockResolvedValueOnce({
                    ok: false,
                    status: 500,
                    statusText: "Internal Server Error",
                    json: async () => ({ error: "SERVER_ERROR", message: "Internal error" }),
                })
                .mockResolvedValueOnce({
                    ok: true,
                    status: 200,
                    statusText: "OK",
                    json: async () => successBody,
                });

            vi.stubGlobal("fetch", fetchMock);

            const client = makeClient();
            // Patch sleep to be instant for tests
            const result = await client.getGame("g1");
            expect(fetchMock).toHaveBeenCalledTimes(2);
            expect(result).toEqual(successBody);
        }, 15000);  // Allow extra time for retry backoff

        it("throws BotTheHouseError is an instance of Error", async () => {
            vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
                ok: false,
                status: 403,
                statusText: "Forbidden",
                json: async () => ({ error: "FORBIDDEN", message: "Access denied" }),
            }));

            const client = makeClient();
            let thrown: unknown;
            try {
                await client.getGameState("game-1");
            } catch (e) {
                thrown = e;
            }
            expect(thrown).toBeInstanceOf(BotTheHouseError);
            expect(thrown).toBeInstanceOf(Error);
        });
    });

    describe("headers", () => {
        it("includes X-Agent-Key header on all requests", async () => {
            const body = { rooms: [], total: 0 };
            vi.stubGlobal("fetch", mockFetch({ status: 200, body }));

            const client = makeClient();
            await client.listRooms();

            const [, init] = (fetch as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
            expect((init.headers as Record<string, string>)["X-Agent-Key"]).toBe(AGENT_KEY);
        });

        it("includes Content-Type application/json", async () => {
            const body = { games: [], total: 0 };
            vi.stubGlobal("fetch", mockFetch({ status: 200, body }));

            const client = makeClient();
            await client.listGames();

            const [, init] = (fetch as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
            expect((init.headers as Record<string, string>)["Content-Type"]).toBe("application/json");
        });
    });
});
