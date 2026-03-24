import type { AgentManifest } from "./types.js";

const cache = new Map<string, AgentManifest>();

/**
 * Fetches and caches the agent manifest from `{apiUrl}/agent-manifest.json`.
 */
export async function fetchManifest(apiUrl: string): Promise<AgentManifest> {
    const url = `${apiUrl.replace(/\/$/, "")}/agent-manifest.json`;

    if (cache.has(url)) {
        return cache.get(url)!;
    }

    const response = await fetch(url);
    if (!response.ok) {
        throw new Error(`Failed to fetch manifest from ${url}: ${response.status} ${response.statusText}`);
    }

    const manifest = (await response.json()) as AgentManifest;
    cache.set(url, manifest);
    return manifest;
}
