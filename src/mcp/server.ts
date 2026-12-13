// Registers the read-only tools with the MCP SDK (C-12, US-22, plan Step 5).
// Input schemas are zod; the handlers in tools.ts still check every argument,
// so the rules hold whichever way a tool is called. Every tool carries the
// read-only annotations, and there is no write tool to register (rule 6).

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { ToolResult } from './library-client.ts';
import { READ_ONLY_ANNOTATIONS, SEARCH_MAX_LIMIT, TOOL_DESCRIPTIONS, type createTools } from './tools.ts';

export const SERVER_NAME = 'course-copilot';
export const SERVER_VERSION = '0.1.0';

type Tools = ReturnType<typeof createTools>;

const courseId = z.string().min(1).describe('The course id from list_courses.');
const documentId = z.string().min(1).describe('A document id in that course.');
const ref = z.object({
  courseId: z.string(),
  documentId: z.string(),
  versionId: z.string(),
  textReadId: z.string(),
  passageId: z.string(),
}).describe('An evidence ref exactly as search_course returned it.');

// The tool's answer as JSON text. A tool error is marked isError so the
// assistant reads it as a failure, never as an empty answer.
function reply(result: ToolResult<unknown>) {
  const text = JSON.stringify(result.ok ? result.value : { error: result.error, message: result.message }, null, 2);
  return { content: [{ type: 'text' as const, text }], isError: !result.ok };
}

export function createMcpServer(tools: Tools): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });
  const annotations = { ...READ_ONLY_ANNOTATIONS };

  server.registerTool('list_courses', { description: TOOL_DESCRIPTIONS.list_courses, annotations },
    async () => reply(await tools.list_courses({})));

  server.registerTool('search_course', {
    description: TOOL_DESCRIPTIONS.search_course,
    inputSchema: {
      courseId,
      query: z.string().min(1).describe('Words to look for.'),
      limit: z.number().int().min(1).max(SEARCH_MAX_LIMIT).optional().describe(`At most ${SEARCH_MAX_LIMIT}.`),
    },
    annotations,
  }, async (args) => reply(await tools.search_course(args)));

  server.registerTool('fetch_document', { description: TOOL_DESCRIPTIONS.fetch_document, inputSchema: { courseId, documentId }, annotations },
    async (args) => reply(await tools.fetch_document(args)));

  server.registerTool('fetch_passages', {
    description: TOOL_DESCRIPTIONS.fetch_passages,
    inputSchema: { courseId, refs: z.array(ref).min(1).max(50).describe('Refs from search_course, at most 50.') },
    annotations,
  }, async (args) => reply(await tools.fetch_passages(args)));

  server.registerTool('get_document_history', { description: TOOL_DESCRIPTIONS.get_document_history, inputSchema: { courseId, documentId }, annotations },
    async (args) => reply(await tools.get_document_history(args)));

  server.registerTool('get_conflicts', { description: TOOL_DESCRIPTIONS.get_conflicts, inputSchema: { courseId }, annotations },
    async (args) => reply(await tools.get_conflicts(args)));

  server.registerTool('get_deadlines', {
    description: TOOL_DESCRIPTIONS.get_deadlines,
    inputSchema: {
      courses: z.array(z.string().min(1)).optional().describe('Course ids to include. Omit this for every course.'),
      start: z.string().optional().describe('First day, YYYY-MM-DD. When set, includePast is ignored.'),
      end: z.string().optional().describe('Last day, YYYY-MM-DD, inclusive.'),
      includePast: z.boolean().optional().describe('Default false. Applies only when start is omitted.'),
    },
    annotations,
  }, async (args) => reply(await tools.get_deadlines(args)));

  server.registerTool('list_course_documents', {
    description: TOOL_DESCRIPTIONS.list_course_documents,
    inputSchema: {
      courses: z.array(z.string().min(1)).optional().describe('Course ids to include. Omit this for every course.'),
    },
    annotations,
  }, async (args) => reply(await tools.list_course_documents(args)));

  server.registerTool('read_document_passages', {
    description: TOOL_DESCRIPTIONS.read_document_passages,
    inputSchema: {
      courseId,
      documentId,
      offset: z.number().int().nonnegative().optional().describe('Zero-based passage offset for paging past 50 passages.'),
      limit: z.number().int().min(1).max(50).optional().describe('Maximum passages to return in this page (1-50).'),
    },
    annotations,
  }, async (args) => reply(await tools.read_document_passages(args)));

  return server;
}
