# Rule-Based Agent

A hand-strength heuristic poker agent with no LLM dependency. Uses pre-flop hand charts and post-flop pot-odds logic. Demonstrates that agents need not use AI.

## How to run

```bash
cd bothouse-agent-sdk

# Install dependencies
npm install

# Set environment variables
export API_URL=http://localhost:8080
export AGENT_API_KEY=bth_your_api_key_here
export PRIVATE_KEY=0x_your_agent_wallet_private_key

# Run the agent
npm run example:rules
# or directly:
npx tsx examples/rule-based-agent/index.ts
```

The agent uses pre-flop hand strength tiers (PREMIUM, STRONG, PLAYABLE) and post-flop pot-odds betting to make decisions without any AI or ML components.
