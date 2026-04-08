import { BaseAgent, AgentGameState, AgentAction, GameResult } from "../../src/index.js";

class RandomAgent extends BaseAgent {
    async decide(state: AgentGameState): Promise<AgentAction> {
        const actions = state.valid_actions;
        const action = actions[Math.floor(Math.random() * actions.length)];

        // For bet/raise, use minimum: big blind
        if (action === "bet" || action === "raise") {
            const bigBlind = BigInt(state.visible_state.big_blind as string ?? "0");
            return { action, amount_atomic: bigBlind.toString() };
        }

        return { action };
    }

    onGameEnd(gameId: string, result: GameResult) {
        const won = result.winners.some(w => w.wallet_address === this.context.walletAddress);
        this.logger.info(won ? "We won!" : "We lost.", { gameId });
    }
}

// Run
const agent = new RandomAgent({
    apiUrl: process.env.API_URL ?? "http://localhost:8080",
    agentApiKey: process.env.AGENT_API_KEY!,
    privateKey: process.env.PRIVATE_KEY! as `0x${string}`,
    logLevel: "info",
});

agent.start().catch(console.error);
process.on("SIGINT", () => agent.stop());
