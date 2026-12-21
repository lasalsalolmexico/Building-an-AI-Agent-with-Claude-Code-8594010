// Airtable MCP client lifecycle helper (PRD §1.2, §12.3). Called from code, never exposed to the Brain.
import { experimental_createMCPClient, type experimental_MCPClient } from '@ai-sdk/mcp';

// Hosted endpoint over Streamable HTTP. 'sse' returns 405 since Airtable's migration (PRD §4.2).
const AIRTABLE_MCP_URL = 'https://mcp.airtable.com/mcp/';

export type AirtableMcp = experimental_MCPClient;

function requireEnv(name: 'AIRTABLE_API_KEY' | 'AIRTABLE_BASE_ID'): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `${name} is not set. Add it to .env (local) or your Codespaces secrets — see PRD §14.1.`,
    );
  }
  return value;
}

export async function getAirtableMcp(): Promise<AirtableMcp> {
  // Fail on config before touching the network, so a missing var never surfaces as a transport error.
  const apiKey = requireEnv('AIRTABLE_API_KEY');
  requireEnv('AIRTABLE_BASE_ID');

  return experimental_createMCPClient({
    transport: {
      type: 'http',
      url: AIRTABLE_MCP_URL,
      headers: { Authorization: `Bearer ${apiKey}` },
    },
  });
}
