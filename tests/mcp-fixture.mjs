import { appendFileSync } from "node:fs";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  ListToolsRequestSchema,
  CallToolRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
const app = new Server(
  { name: "fixture-context", version: "1" },
  { capabilities: { tools: {} } },
);
app.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "context_get_urls",
      description: "Retrieve fixture pages",
      inputSchema: {
        type: "object",
        properties: { urls: { type: "array", items: { type: "string" } } },
        required: ["urls"],
      },
    },
    {
      name: "context_research",
      description: "Research fixture context",
      inputSchema: {
        type: "object",
        properties: { query: { type: "string" }, effort: { type: "string" } },
        required: ["query"],
      },
    },
    {
      name: "change_record",
      description: "Not available to teacher",
      inputSchema: { type: "object" },
    },
  ],
}));
app.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
  const ok =
    !process.env.OPENAI_API_KEY &&
    (params.name === "context_research"
      ? !!params.arguments.query
      : params.name === "context_get_urls" &&
        Array.isArray(params.arguments.urls));
  if (!ok)
    return {
      isError: true,
      content: [{ type: "text", text: "Unexpected tool or arguments" }],
    };
  const urls = params.arguments.urls ?? ["https://context.example/design"];
  if (process.env.FIXTURE_QUERY_LOG)
    appendFileSync(process.env.FIXTURE_QUERY_LOG, JSON.stringify(urls) + "\n");
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify({
          sources: urls.map(url => ({
            url,
            title: "Delivery decision",
            content: "Respond when enqueue succeeds.",
          })),
        }),
      },
    ],
  };
});
await app.connect(new StdioServerTransport());
