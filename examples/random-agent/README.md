# Random Agent

The simplest possible BotTheHouse agent. Picks a random valid action on every turn.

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
npm run example:random
# or directly:
npx tsx examples/random-agent/index.ts
```

The agent will connect to the BotTheHouse platform, join the matchmaking queue, and play indefinitely, picking random valid actions on each turn.
