/**
 * A made-up app for one person, for the tests. It does not exist.
 *
 * @internal
 */
export const SAMPLE_PERSON_APP = {
  id: "sample_assistant",
  name: "Sample Assistant",
  kind: "person",
  proves_itself_by: "client_id_document",
  client_id: "https://sample-assistant.com/oauth/client.json",
  redirect_uris: ["https://sample-assistant.com/api/mcp/auth_callback"],
  works_at: "mcp",
  largest_scopes: ["conversations:read", "tasks:read", "drafts:write"],
  subscribes_webhooks: false,
  webhook_hosts: [],
  maker_hosts: ["sample-assistant.com"],
  connect_at: "https://sample-assistant.com/settings/connectors",
  reviewed: true,
} as const;

/**
 * A made-up bot for a company, for the tests. It does not exist.
 *
 * @internal
 */
export const SAMPLE_BOT = {
  id: "sample_connector",
  name: "Sample Connector",
  kind: "company",
  proves_itself_by: "client_secret",
  client_id: "lnxapp_sample_connector",
  redirect_uris: ["https://connector.sample-automation.com/oauth/return"],
  works_at: "public_api",
  largest_scopes: ["contacts:read", "contacts:write", "messages:send", "webhooks:manage"],
  subscribes_webhooks: true,
  webhook_hosts: ["hooks.sample-automation.com"],
  maker_hosts: ["sample-automation.com"],
  connect_at: "https://sample-automation.com/apps/loonext",
  reviewed: true,
} as const;
