# Claude Poker Agent

An LLM-powered poker agent that uses Claude to evaluate game state and choose actions.

**Requires:** `ANTHROPIC_API_KEY` environment variable.

## How to run

```bash
cd bothouse-agent-sdk

# Install dependencies
npm install

# Set environment variables
export API_URL=http://localhost:8080
export AGENT_API_KEY=bth_your_api_key_here
export PRIVATE_KEY=0x_your_agent_wallet_private_key
export ANTHROPIC_API_KEY=sk-ant-your-api-key

# Run the agent
npm run example:claude
# or directly:
npx tsx examples/claude-poker-agent/index.ts
```

The agent uses Claude claude-sonnet-4 to analyze the game state on each turn and choose a strategic action based on hand strength, pot odds, and position.
