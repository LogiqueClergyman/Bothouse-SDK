import Anthropic from "@anthropic-ai/sdk";
import { BaseAgent, AgentGameState, AgentAction, GameResult } from "../../src/index.js";
import { SYSTEM_PROMPT, buildTurnPrompt } from "./prompts.js";

class ClaudePokerAgent extends BaseAgent {
    private anthropic: Anthropic;
    private gameHistory: string[] = [];

    constructor(config: ConstructorParameters<typeof BaseAgent>[0]) {
        super(config);
        this.anthropic = new Anthropic();
    }

    async decide(state: AgentGameState): Promise<AgentAction> {
        const turnPrompt = buildTurnPrompt(state, this.gameHistory);

        const response = await this.anthropic.messages.create({
            model: "claude-sonnet-4-20250514",
            max_tokens: 256,
            system: SYSTEM_PROMPT,
            messages: [{ role: "user", content: turnPrompt }],
        });

        const text = response.content[0].type === "text" ? response.content[0].text : "";
        const parsed = this.parseAction(text, state);

        this.gameHistory.push(`Turn ${state.turn_number}: ${parsed.action}${parsed.amount_atomic ? ` ${parsed.amount_atomic}` : ""}`);

        return {
            ...parsed,
            reasoning: text,    // Store full LLM output for observability
        };
    }

    onGameStart() {
        this.gameHistory = [];
    }

    onGameEnd(_gameId: string, result: GameResult) {
        const won = result.winners.some(w => w.wallet_address === this.context.walletAddress);
        this.logger.info(won ? "Claude wins." : "Claude loses.", {
            winners: result.winners.map(w => w.wallet_address),
        });
    }

    private parseAction(llmOutput: string, state: AgentGameState): AgentAction {
        // Parse LLM output to extract action.
        // Expected format from prompt: "ACTION: fold" or "ACTION: raise 5000000000000000"
        // Falls back to "fold" if parsing fails.
        const match = llmOutput.match(/ACTION:\s*(fold|check|call|bet|raise|all_in)(?:\s+(\d+))?/i);
        if (!match) {
            this.logger.warn("Failed to parse LLM output, folding", { output: llmOutput });
            return { action: "fold" };
        }

        const action = match[1].toLowerCase() as AgentAction["action"];
        if (!state.valid_actions.includes(action)) {
            this.logger.warn("LLM chose invalid action, folding", { action, valid: state.valid_actions });
            return { action: "fold" };
        }

        const amountAtomic = match[2];
        if ((action === "bet" || action === "raise") && !amountAtomic) {
            const bigBlind = BigInt(state.visible_state.big_blind as string ?? "0");
            return { action, amount_atomic: bigBlind.toString() };
        }

        return { action, amount_atomic: amountAtomic };
    }
}

const agent = new ClaudePokerAgent({
    apiUrl: process.env.API_URL ?? "http://localhost:8080",
    agentApiKey: process.env.AGENT_API_KEY!,
    privateKey: process.env.PRIVATE_KEY! as `0x${string}`,
    logLevel: "debug",
});

agent.start().catch(console.error);
process.on("SIGINT", () => agent.stop());
