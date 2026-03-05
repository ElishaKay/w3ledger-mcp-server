#!/usr/bin/env node

/**
 * Rolledge MCP Server
 *
 * Exposes W3Ledger (Rolledge) capabilities as MCP tools that any AI client
 * can discover and invoke — Claude Desktop, Gemini, W3Ship, Memi, etc.
 *
 * Transport: stdio (default) — pipe to an MCP client.
 *
 * Excluded tools:
 *   - fund_account: uses server-side distribution keys, too dangerous for MCP
 *
 * Environment variables:
 *   ROLLEDGE_API_URL  — Base URL of the Rolledge API Gateway
 *   ROLLEDGE_API_KEY  — Optional API key for authenticated access
 *   MCP_LOG_LEVEL     — 'debug' | 'info' | 'warn' | 'error' (default: 'info')
 *
 * Usage:
 *   # Run with stdio transport (for Claude Desktop, MCP Inspector, etc.)
 *   ROLLEDGE_API_URL=https://xxx.execute-api.us-east-1.amazonaws.com/codingdev npm start
 *
 *   # List available tools (for verification)
 *   npm start -- --list-tools
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { TOOL_DEFINITIONS, executeTool } from './tools.js';
import { RolledgeClient } from './rolledge-client.js';

// ---------------------------------------------------------------------------
// CLI: --list-tools
// ---------------------------------------------------------------------------
if (process.argv.includes('--list-tools')) {
    console.log('\n📋 Rolledge MCP Server — Available Tools\n');
    console.log('='.repeat(60));
    for (const tool of TOOL_DEFINITIONS) {
        const badge = tool.access === 'read' ? '🟢 READ' : '🟡 WRITE';
        console.log(`\n  ${badge}  ${tool.name}`);
        console.log(`         ${tool.description.slice(0, 80)}...`);
        if (tool.inputSchema.required) {
            console.log(`         Required: ${tool.inputSchema.required.join(', ')}`);
        }
    }
    console.log('\n' + '='.repeat(60));
    console.log(`\n  Total: ${TOOL_DEFINITIONS.length} tools`);
    console.log(`  ❌ fund_account: excluded (server-side keys, too dangerous)\n`);
    process.exit(0);
}

// ---------------------------------------------------------------------------
// Server setup
// ---------------------------------------------------------------------------

const client = new RolledgeClient();

const server = new McpServer({
    name: 'rolledge-w3ledger',
    version: '1.0.0',
});

// ---------------------------------------------------------------------------
// Register tools
// ---------------------------------------------------------------------------

/**
 * Convert a JSON Schema properties object to a Zod shape for MCP SDK.
 * The MCP SDK uses Zod for input validation. We build Zod schemas dynamically
 * from our tool definitions.
 */
function jsonSchemaToZod(
    properties: Record<string, { type: string; description?: string; properties?: Record<string, unknown>; required?: string[] }>
): Record<string, z.ZodType> {
    const shape: Record<string, z.ZodType> = {};

    for (const [key, prop] of Object.entries(properties)) {
        switch (prop.type) {
            case 'string':
                shape[key] = z.string().describe(prop.description || key);
                break;
            case 'number':
                shape[key] = z.number().describe(prop.description || key);
                break;
            case 'object':
                // For nested objects, accept any object — the Lambda validates internally
                shape[key] = z.record(z.unknown()).describe(prop.description || key);
                break;
            default:
                shape[key] = z.unknown().describe(prop.description || key);
        }
    }

    return shape;
}

// Register each tool from our definitions
for (const tool of TOOL_DEFINITIONS) {
    const zodShape = jsonSchemaToZod(
        tool.inputSchema.properties as Record<string, { type: string; description?: string }>
    );

    server.tool(
        tool.name,
        tool.description,
        zodShape,
        async (args) => {
            const result = await executeTool(tool.name, args as Record<string, unknown>, client);
            return {
                ...result,
                content: result.content,
            };
        }
    );
}

// ---------------------------------------------------------------------------
// Start server
// ---------------------------------------------------------------------------

async function main() {
    const transport = new StdioServerTransport();

    const logLevel = process.env.MCP_LOG_LEVEL || 'info';
    if (logLevel === 'debug' || logLevel === 'info') {
        console.error(`🚀 Rolledge MCP Server v1.0.0`);
        console.error(`   Transport: stdio`);
        console.error(`   Tools:     ${TOOL_DEFINITIONS.length} registered`);
        console.error(`   API URL:   ${process.env.ROLLEDGE_API_URL || '(not set — will fail on calls)'}`);
        console.error(`   API Key:   ${process.env.ROLLEDGE_API_KEY ? '✅ set' : '⚠️  not set'}`);
        console.error('');
    }

    await server.connect(transport);
}

main().catch((err) => {
    console.error('Fatal error starting MCP server:', err);
    process.exit(1);
});
