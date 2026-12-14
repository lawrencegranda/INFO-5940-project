// Starts the read-only MCP server over stdio for Codex CLI (plan Step 5).
// It does not start the library (decision 7) and writes nothing to data/.
// stdout carries the protocol only; messages for people go to stderr.

import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createLibraryClient, DEFAULT_LIBRARY_URL } from './library-client.ts';
import { createMcpServer } from './server.ts';
import { createTools } from './tools.ts';

const server = createMcpServer(createTools(createLibraryClient({ baseUrl: DEFAULT_LIBRARY_URL })));
await server.connect(new StdioServerTransport());
process.stderr.write(`Course Copilot MCP is running (read-only, library at ${DEFAULT_LIBRARY_URL}).\n`);
