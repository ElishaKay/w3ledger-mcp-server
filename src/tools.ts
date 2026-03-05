/**
 * MCP Tool definitions for the Rolledge (W3Ledger) API.
 *
 * Each tool maps 1:1 to an existing Lambda function behind API Gateway.
 * The MCP server simply translates tool calls to HTTP requests.
 *
 * ⚠️  FundAccount is intentionally EXCLUDED — it uses server-side
 *     distribution keys and can credit anyone. Too dangerous for MCP.
 *
 * Security model:
 *   - Read tools (check_balance): safe for any caller
 *   - Write tools (create/claim): require cryptographic signatures
 *     from the caller's private key — AI cannot forge these
 */

import { RolledgeClient } from './rolledge-client.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ToolDefinition {
    name: string;
    description: string;
    inputSchema: {
        type: 'object';
        properties: Record<string, JsonSchema>;
        required?: string[];
    };
    /** 'read' tools are safe; 'write' tools modify state (require signatures). */
    access: 'read' | 'write';
}

interface JsonSchema {
    type: string;
    description?: string;
    properties?: Record<string, JsonSchema>;
    required?: string[];
    items?: JsonSchema;
    enum?: string[];
    minimum?: number;
    maximum?: number;
}

export interface ToolResult {
    content: Array<{ type: 'text'; text: string }>;
    isError?: boolean;
}

// ---------------------------------------------------------------------------
// Tool catalog
// ---------------------------------------------------------------------------

export const TOOL_DEFINITIONS: ToolDefinition[] = [
    // ── Read ────────────────────────────────────────────────────────────
    {
        name: 'check_balance',
        description:
            'Check the token balances (DAH, DAHYM, DAHLOR, W3SH) for a public key. ' +
            'Returns total balance, per-token breakdown, maturity info, merchant breakdown, ' +
            'and W3SH loyalty tier (Seed/Twig/Kindling/Log/Joist) with cashback rate and progress.',
        inputSchema: {
            type: 'object',
            properties: {
                player_publickey: {
                    type: 'string',
                    description: 'The public key (hex) to check balances for.',
                },
            },
            required: ['player_publickey'],
        },
        access: 'read',
    },

    // ── Gift Cards ──────────────────────────────────────────────────────
    {
        name: 'create_gift_card',
        description:
            'Create a gift card by debiting the customer\'s DAH balance. ' +
            'Requires dual signatures (customer + distribution). ' +
            'The card value is escrowed until the recipient claims it.',
        inputSchema: {
            type: 'object',
            properties: {
                customer_public_key: {
                    type: 'string',
                    description: 'Public key of the customer funding the gift card.',
                },
                customer_partyKey: {
                    type: 'string',
                    description: 'Party key identifying the customer.',
                },
                cardInfo: {
                    type: 'object',
                    description: 'Gift card details.',
                    properties: {
                        message: { type: 'string', description: 'Gift card message.' },
                        cardValue: {
                            type: 'number',
                            description: 'Value in DAH tokens (max 10,000).',
                            minimum: 0.01,
                            maximum: 10000,
                        },
                        selected_merchant: {
                            type: 'string',
                            description: 'Merchant the card is for.',
                        },
                        url: { type: 'string', description: 'Optional URL for the card.' },
                        customer_signature: {
                            type: 'string',
                            description: 'Customer\'s card signature.',
                        },
                    },
                    required: ['message', 'cardValue', 'selected_merchant'],
                },
                signature: {
                    type: 'string',
                    description: 'Customer transaction signature (EVM personal_sign).',
                },
                distributionSignature: {
                    type: 'string',
                    description: 'Distribution account co-signature for dual signing.',
                },
                timestamp: {
                    type: 'string',
                    description: 'ISO 8601 timestamp of the transaction.',
                },
            },
            required: [
                'customer_public_key',
                'customer_partyKey',
                'cardInfo',
                'signature',
                'distributionSignature',
                'timestamp',
            ],
        },
        access: 'write',
    },

    {
        name: 'claim_gift_card',
        description:
            'Claim a gift card and credit the claimer\'s DAH balance. ' +
            'Only cards with status ISSUED can be claimed.',
        inputSchema: {
            type: 'object',
            properties: {
                player_publickey: {
                    type: 'string',
                    description: 'Public key of the person claiming the card.',
                },
                cardInfo: {
                    type: 'object',
                    description: 'Gift card to claim (must include verification fields).',
                    properties: {
                        card_id: { type: 'string', description: 'Unique gift card ID.' },
                        card_public_key: {
                            type: 'string',
                            description: 'Card\'s public key for verification.',
                        },
                        digital_signature: {
                            type: 'string',
                            description: 'Card\'s digital signature.',
                        },
                        message: { type: 'string', description: 'Gift card message.' },
                        cardValue: { type: 'number', description: 'Card value.' },
                        selected_merchant: {
                            type: 'string',
                            description: 'Merchant the card is for.',
                        },
                        status: {
                            type: 'string',
                            description: 'Must be ISSUED.',
                            enum: ['ISSUED'],
                        },
                    },
                    required: [
                        'card_id',
                        'card_public_key',
                        'digital_signature',
                        'message',
                        'cardValue',
                        'selected_merchant',
                        'status',
                    ],
                },
            },
            required: ['player_publickey', 'cardInfo'],
        },
        access: 'write',
    },

    // ── Sponsor Cards ───────────────────────────────────────────────────
    {
        name: 'create_sponsor_card',
        description:
            'Create a location-based sponsor card by debiting the sponsor\'s DAH balance. ' +
            'Requires dual signatures. The card can be claimed by users near the sponsor location.',
        inputSchema: {
            type: 'object',
            properties: {
                sponsor_public_key: {
                    type: 'string',
                    description: 'Public key of the sponsor funding the card.',
                },
                cardInfo: {
                    type: 'object',
                    description: 'Sponsor card details.',
                    properties: {
                        sponsor_name: {
                            type: 'string',
                            description: 'Name of the sponsor (max 100 chars).',
                        },
                        message: {
                            type: 'string',
                            description: 'Sponsor message (max 500 chars).',
                        },
                        cardValue: {
                            type: 'number',
                            description: 'Value in DAH tokens (max 10,000).',
                            minimum: 0.01,
                            maximum: 10000,
                        },
                    },
                    required: ['sponsor_name', 'message', 'cardValue'],
                },
                sponsor_location: {
                    type: 'object',
                    description: 'GPS coordinates where the card can be claimed.',
                    properties: {
                        lat: {
                            type: 'number',
                            description: 'Latitude (-90 to 90).',
                            minimum: -90,
                            maximum: 90,
                        },
                        lng: {
                            type: 'number',
                            description: 'Longitude (-180 to 180).',
                            minimum: -180,
                            maximum: 180,
                        },
                    },
                    required: ['lat', 'lng'],
                },
                signature: {
                    type: 'string',
                    description: 'Sponsor transaction signature (EVM personal_sign).',
                },
                distributionSignature: {
                    type: 'string',
                    description: 'Distribution account co-signature for dual signing.',
                },
                timestamp: {
                    type: 'string',
                    description: 'ISO 8601 timestamp of the transaction.',
                },
            },
            required: [
                'sponsor_public_key',
                'cardInfo',
                'sponsor_location',
                'signature',
                'distributionSignature',
                'timestamp',
            ],
        },
        access: 'write',
    },

    {
        name: 'claim_sponsor_card',
        description:
            'Claim a sponsor card and credit the claimer\'s DAH balance. ' +
            'Only cards with status ISSUED can be claimed.',
        inputSchema: {
            type: 'object',
            properties: {
                player_publickey: {
                    type: 'string',
                    description: 'Public key of the person claiming the card.',
                },
                cardInfo: {
                    type: 'object',
                    description:
                        'Sponsor card to claim (must include verification fields).',
                    properties: {
                        card_id: { type: 'string', description: 'Unique sponsor card ID.' },
                        card_public_key: {
                            type: 'string',
                            description: 'Card\'s public key for verification.',
                        },
                        digital_signature: {
                            type: 'string',
                            description: 'Card\'s digital signature.',
                        },
                        message: { type: 'string', description: 'Sponsor message.' },
                        cardValue: { type: 'number', description: 'Card value.' },
                        sponsor_name: { type: 'string', description: 'Sponsor name.' },
                        status: {
                            type: 'string',
                            description: 'Must be ISSUED.',
                            enum: ['ISSUED'],
                        },
                    },
                    required: [
                        'card_id',
                        'card_public_key',
                        'digital_signature',
                        'message',
                        'cardValue',
                        'sponsor_name',
                        'status',
                    ],
                },
            },
            required: ['player_publickey', 'cardInfo'],
        },
        access: 'write',
    },

    // ── Purchases ───────────────────────────────────────────────────────
    {
        name: 'purchase_product',
        description:
            'Purchase a product by debiting the sender\'s DAH balance and crediting ' +
            'the receiver (merchant). Requires dual signatures.',
        inputSchema: {
            type: 'object',
            properties: {
                sender_public_key: {
                    type: 'string',
                    description: 'Public key of the buyer.',
                },
                receiver_public_key: {
                    type: 'string',
                    description: 'Public key of the merchant receiving payment.',
                },
                orderDetails: {
                    type: 'object',
                    description: 'Order information.',
                    properties: {
                        totalAmount: {
                            type: 'number',
                            description: 'Total purchase amount.',
                            minimum: 0.01,
                        },
                        orderNumber: {
                            type: 'string',
                            description: 'Unique order number.',
                        },
                    },
                    required: ['totalAmount', 'orderNumber'],
                },
                sender_signature: {
                    type: 'string',
                    description: 'Buyer\'s transaction signature.',
                },
                receiver_signature: {
                    type: 'string',
                    description: 'Merchant\'s co-signature for dual signing.',
                },
                timestamp: {
                    type: 'string',
                    description: 'ISO 8601 timestamp.',
                },
            },
            required: [
                'sender_public_key',
                'receiver_public_key',
                'orderDetails',
                'sender_signature',
                'receiver_signature',
                'timestamp',
            ],
        },
        access: 'write',
    },
];

// ---------------------------------------------------------------------------
// Tool execution
// ---------------------------------------------------------------------------

/** Route a tool call to the corresponding Rolledge API endpoint. */
export async function executeTool(
    name: string,
    args: Record<string, unknown>,
    client: RolledgeClient
): Promise<ToolResult> {
    try {
        switch (name) {
            case 'check_balance': {
                const key = args.player_publickey as string;
                const res = await client.get('/checkbalance', {
                    player_publickey: key,
                });
                return toResult(res.data, !res.ok);
            }

            case 'create_gift_card': {
                const res = await client.post('/giftcard', args);
                return toResult(res.data, !res.ok);
            }

            case 'claim_gift_card': {
                const res = await client.post('/claimGift', args);
                return toResult(res.data, !res.ok);
            }

            case 'create_sponsor_card': {
                const res = await client.post('/sponsor-card', args);
                return toResult(res.data, !res.ok);
            }

            case 'claim_sponsor_card': {
                const res = await client.post('/claim-sponsor-card', args);
                return toResult(res.data, !res.ok);
            }

            case 'purchase_product': {
                const res = await client.post('/product-purchase', args);
                return toResult(res.data, !res.ok);
            }

            default:
                return {
                    content: [{ type: 'text', text: `Unknown tool: ${name}` }],
                    isError: true,
                };
        }
    } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        return {
            content: [{ type: 'text', text: `Tool execution error: ${message}` }],
            isError: true,
        };
    }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function toResult(data: Record<string, unknown>, isError: boolean): ToolResult {
    return {
        content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
        isError,
    };
}
