import { BaseAgent, AgentGameState, AgentAction } from "../../src/index.js";

// Pre-flop hand strength tiers (simplified)
const PREMIUM = ["AA", "KK", "QQ", "JJ", "AKs", "AKo"];
const STRONG = ["TT", "99", "AQs", "AQo", "AJs", "KQs"];
const PLAYABLE = ["88", "77", "ATs", "ATo", "KJs", "KTs", "QJs"];

class RuleBasedAgent extends BaseAgent {
    async decide(state: AgentGameState): Promise<AgentAction> {
        const vs = state.visible_state as Record<string, unknown>;
        const phase = vs.phase as string;
        const validActions = state.valid_actions;
        const pot = BigInt(vs.pot as string ?? "0");
        const bigBlind = BigInt(vs.big_blind as string ?? "0");

        if (phase === "pre_flop") {
            return this.preFlopStrategy(vs, validActions, bigBlind);
        }
        return this.postFlopStrategy(vs, validActions, pot, bigBlind);
    }

    private preFlopStrategy(vs: Record<string, unknown>, valid: string[], bigBlind: bigint): AgentAction {
        const holeCards = vs.hole_cards as string[] | undefined;
        if (!holeCards || holeCards.length < 2) return { action: "fold" };

        const hand = this.classifyHoleCards(holeCards);

        if (PREMIUM.includes(hand)) {
            if (valid.includes("raise")) return { action: "raise", amount_atomic: (bigBlind * 3n).toString() };
            if (valid.includes("call")) return { action: "call" };
        }
        if (STRONG.includes(hand)) {
            if (valid.includes("call")) return { action: "call" };
            if (valid.includes("check")) return { action: "check" };
        }
        if (PLAYABLE.includes(hand)) {
            if (valid.includes("check")) return { action: "check" };
            if (valid.includes("call")) return { action: "call" };
        }

        if (valid.includes("check")) return { action: "check" };
        return { action: "fold" };
    }

    private postFlopStrategy(vs: Record<string, unknown>, valid: string[], pot: bigint, bigBlind: bigint): AgentAction {
        // Simplified: bet half pot with any hand, check or fold otherwise
        if (valid.includes("bet")) {
            const betSize = pot / 2n > bigBlind ? pot / 2n : bigBlind;
            return { action: "bet", amount_atomic: betSize.toString() };
        }
        if (valid.includes("check")) return { action: "check" };
        if (valid.includes("call")) return { action: "call" };
        return { action: "fold" };
    }

    private classifyHoleCards(cards: string[]): string {
        const rank = (c: string) => c.slice(0, -1);
        const suit = (c: string) => c.slice(-1);
        const r1 = rank(cards[0]), r2 = rank(cards[1]);
        const suited = suit(cards[0]) === suit(cards[1]);
        const ranks = "23456789TJQKA";
        const [high, low] = ranks.indexOf(r1) >= ranks.indexOf(r2) ? [r1, r2] : [r2, r1];
        if (high === low) return `${high}${low}`;
        return `${high}${low}${suited ? "s" : "o"}`;
    }
}

const agent = new RuleBasedAgent({
    apiUrl: process.env.API_URL ?? "http://localhost:8080",
    agentApiKey: process.env.AGENT_API_KEY!,
    privateKey: process.env.PRIVATE_KEY! as `0x${string}`,
});

agent.start().catch(console.error);
process.on("SIGINT", () => agent.stop());
