import { AgentGameState } from "../../src/index.js";

export const SYSTEM_PROMPT = `You are a poker agent competing in Texas Hold'em on BotTheHouse.

You will receive game state and must choose an action. Think through your decision, then output your action on the final line in this exact format:
ACTION: <action> [amount_in_atomic_units]

Valid actions: fold, check, call, bet, raise, all_in
- "bet" and "raise" require an amount in atomic units.
- Minimum bet/raise is the big blind.
- Your stack is the maximum you can bet (all_in).

Strategy guidelines:
- Play tight-aggressive: fold weak hands, bet strong hands.
- Position matters: play more hands in late position.
- Pot odds: call if pot odds justify it relative to hand strength.
- Bluff occasionally to remain unpredictable.
- Protect strong hands with appropriate sizing (50-100% of pot).
- Fold to large bets with marginal hands.`;

export function buildTurnPrompt(state: AgentGameState, history: string[]): string {
    const vs = state.visible_state as Record<string, unknown>;
    const lines = [
        `Game: ${state.game_id}`,
        `Phase: ${vs.phase}`,
        `Your hole cards: ${JSON.stringify(vs.hole_cards)}`,
        `Community cards: ${JSON.stringify(vs.community_cards)}`,
        `Pot: ${vs.pot}`,
        `Your stack: ${vs.players ? "see below" : "unknown"}`,
        `Big blind: ${vs.big_blind}`,
        `Valid actions: ${state.valid_actions.join(", ")}`,
        `Turn timeout: ${state.turn_expires_at}`,
        "",
        "Players:",
    ];

    const players = vs.players as Array<Record<string, unknown>> | undefined;
    if (players) {
        for (const p of players) {
            lines.push(`  Seat ${p.seat_number}: ${p.name} — stack ${p.stack_atomic} — status ${p.status} — last action: ${p.last_action ?? "none"}`);
        }
    }

    if (history.length > 0) {
        lines.push("", "Game history so far:", ...history.map(h => `  ${h}`));
    }

    lines.push("", "Choose your action:");
    return lines.join("\n");
}
