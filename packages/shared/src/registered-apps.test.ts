import { describe, expect, it } from "vitest";

import apps from "../data/registered-apps.json" with { type: "json" };
import reserved from "../data/reserved-app-names.json" with { type: "json" };
import {
  appNameSkeleton,
  isReservedAppName,
  REGISTERED_APPS,
  registeredApp,
  registeredAppProblems,
  registeredAppRedirects,
  registeredAppsOffered,
  registeredAppWebhookHost,
  RESERVED_APP_NAMES,
  reservedAppNameProblems,
} from "./registered-apps";
import { SAMPLE_BOT, SAMPLE_PERSON_APP } from "./registered-apps-sample";

const person = (changes: Record<string, unknown> = {}) => ({ ...SAMPLE_PERSON_APP, ...changes });
const bot = (changes: Record<string, unknown> = {}) => ({ ...SAMPLE_BOT, ...changes });

describe("the lists in the repository", () => {
  it("keep to the floor", () => {
    expect(registeredAppProblems(apps)).toEqual([]);
    expect(reservedAppNameProblems(reserved)).toEqual([]);
  });

  it("reserve the name of every app on the list", () => {
    for (const app of REGISTERED_APPS) expect(isReservedAppName(app.name), app.name).toBe(true);
  });

  it("cannot be changed while the program runs", () => {
    expect(Object.isFrozen(REGISTERED_APPS)).toBe(true);
    expect(Object.isFrozen(RESERVED_APP_NAMES)).toBe(true);
    for (const entry of RESERVED_APP_NAMES) expect(Object.isFrozen(entry)).toBe(true);
    expect(() => (REGISTERED_APPS as unknown[]).push(SAMPLE_BOT)).toThrow(TypeError);
  });

  it("two sound sample apps have no problems, so the cases below fail for their own reason", () => {
    expect(registeredAppProblems([person(), bot()])).toEqual([]);
  });
});

describe("what the floor refuses in the list of registered apps", () => {
  it.each([
    ["something that is no list", { claude: true }, /unreadable/],
    ["a field nobody defined", [person({ trusted: true })], /not an app/],
    ["an app nobody reviewed", [person({ reviewed: false })], /not reviewed/],
    ["an app for one person with a secret", [person({ proves_itself_by: "client_secret" })], /must be a public client/],
    ["an app for one person at the public API", [person({ works_at: "public_api" })], /works only at the MCP server/],
    ["a bot without a secret", [bot({ proves_itself_by: "client_id_document" })], /must hold a secret/],
    ["a bot at the MCP server", [bot({ works_at: "mcp" })], /works only at the public API/],
    ["a client id by pattern", [person({ client_id: "https://*.sample-assistant.com/oauth/client.json" })], /exact https address/],
    ["a client id over plain http", [person({ client_id: "http://sample-assistant.com/oauth/client.json" })], /exact https address/],
    ["a client id with a question mark", [person({ client_id: "https://sample-assistant.com/oauth/client.json?v=2" })], /exact https address/],
    ["a client id that is a whole site", [person({ client_id: "https://sample-assistant.com/" })], /exact https address/],
    ["a client id on a bare number", [person({ client_id: "https://203.0.113.7/client.json" })], /exact https address/],
    ["a client id in capitals a browser would rewrite", [person({ client_id: "https://Sample-Assistant.com/oauth/client.json" })], /exact https address/],
    ["a client id with a name before the host", [person({ client_id: "https://sample-assistant.com@other.com/client.json" })], /exact https address/],
    ["an address as a bot's client id", [bot({ client_id: "https://sample-automation.com/client.json" })], /client id of ours/],
    ["a redirect by pattern", [person({ redirect_uris: ["https://sample-assistant.com/*"] })], /redirect address/],
    ["a redirect over plain http", [person({ redirect_uris: ["http://sample-assistant.com/callback"] })], /redirect address/],
    ["a redirect to the person's own computer", [person({ redirect_uris: ["https://localhost/callback"] })], /redirect address/],
    ["a redirect to a number on the same computer", [person({ redirect_uris: ["https://127.0.0.1/callback"] })], /redirect address/],
    ["a redirect to a port", [person({ redirect_uris: ["https://sample-assistant.com:8443/callback"] })], /redirect address/],
    ["a redirect into a program", [person({ redirect_uris: ["sampleapp://callback"] })], /redirect address/],
    ["a redirect with a fragment", [person({ redirect_uris: ["https://sample-assistant.com/callback#x"] })], /redirect address/],
    ["a redirect that ends in an empty fragment", [person({ redirect_uris: ["https://sample-assistant.com/callback#"] })], /redirect address/],
    ["a redirect that ends in an empty question mark", [person({ redirect_uris: ["https://sample-assistant.com/callback?"] })], /redirect address/],
    ["a redirect with an encoded nothing", [person({ redirect_uris: ["https://sample-assistant.com/callback%00"] })], /redirect address/],
    ["a redirect to a name written in another alphabet", [person({ redirect_uris: ["https://xn--sample-assistnt-ffb.com/callback"] })], /redirect address/],
    ["a redirect to us", [person({ redirect_uris: ["https://app.loonext.com/callback"] })], /redirect address/],
    ["a redirect to our other name", [person({ redirect_uris: ["https://app.loonext.app/callback"] })], /redirect address/],
    ["a redirect to our server's other address", [person({ redirect_uris: ["https://loonext-api.sample-account.workers.dev/callback"] })], /redirect address/],
    ["a redirect to a name rented on somebody else's host", [person({ redirect_uris: ["https://sample-assistant.github.io/callback"] })], /redirect address/],
    ["a client id on a host anybody can publish to", [person({ client_id: "https://raw.githubusercontent.com/sample/assistant/client.json" })], /exact https address/],
    ["a client id that ends in an empty question mark", [person({ client_id: "https://sample-assistant.com/oauth/client.json?" })], /exact https address/],
    ["a client id that ends in an empty fragment", [person({ client_id: "https://sample-assistant.com/oauth/client.json#" })], /exact https address/],
    ["a client id at our own address", [person({ client_id: "https://api.loonext.com/oauth/client.json" })], /exact https address/],
    ["a redirect with letters that only look the same", [person({ redirect_uris: ["https://sample-assistаnt.com/callback"] })], /redirect address/],
    ["a redirect with dots to climb out", [person({ redirect_uris: ["https://sample-assistant.com/a/../callback"] })], /redirect address/],
    ["no redirect at all", [person({ redirect_uris: [] })], /not an app/],
    ["the same redirect twice", [person({ redirect_uris: [SAMPLE_PERSON_APP.redirect_uris[0], SAMPLE_PERSON_APP.redirect_uris[0]] })], /redirect address twice/],
    ["a send for an app for one person", [person({ largest_scopes: ["tasks:read", "messages:send"] })], /its kind may not hold/],
    ["a permission that does not exist", [bot({ largest_scopes: ["billing:write"], subscribes_webhooks: false, webhook_hosts: [] })], /its kind may not hold/],
    ["drafts for a bot", [bot({ largest_scopes: ["drafts:write"], subscribes_webhooks: false, webhook_hosts: [] })], /its kind may not hold/],
    ["no permission at all", [bot({ largest_scopes: [] })], /not an app/],
    ["the webhook permission without the yes", [bot({ subscribes_webhooks: false, webhook_hosts: [] })], /its kind may not hold/],
    ["webhooks for an app for one person", [person({ subscribes_webhooks: true, webhook_hosts: ["hooks.sample-assistant.com"] })], /only a bot for the company/],
    ["webhooks to anywhere", [bot({ webhook_hosts: [] })], /names no host/],
    ["webhooks to a pattern", [bot({ webhook_hosts: ["*.sample-automation.com"] })], /webhook host/],
    ["webhooks to a whole address", [bot({ webhook_hosts: ["https://hooks.sample-automation.com"] })], /webhook host/],
    ["webhooks to a bare number", [bot({ webhook_hosts: ["203.0.113.7"] })], /webhook host/],
    ["webhooks to a name inside the network", [bot({ webhook_hosts: ["hooks.internal"] })], /webhook host/],
    ["webhooks to us", [bot({ webhook_hosts: ["api.loonext.com"] })], /webhook host/],
    ["webhooks to every site of a country", [bot({ webhook_hosts: ["co.uk"] })], /webhook host/],
    ["webhooks to a whole company's site", [bot({ webhook_hosts: ["sample-automation.com"] })], /webhook host/],
    ["webhooks to a host anybody can rent a name on", [bot({ webhook_hosts: ["amazonaws.com"] })], /webhook host/],
    ["webhooks to a rented name", [bot({ webhook_hosts: ["hooks-sample.s3.amazonaws.com"] })], /webhook host/],
    ["webhooks to a rented program", [bot({ webhook_hosts: ["hooks-sample.a.run.app"] })], /webhook host/],
    ["webhooks to a place anybody can read them", [bot({ webhook_hosts: ["sample.webhook.site"] })], /webhook host/],
    ["a redirect to a rented store", [person({ redirect_uris: ["https://storage.googleapis.com/sample/callback"] })], /redirect address/],
    ["webhooks to our other name", [bot({ webhook_hosts: ["hooks.loonext.app"] })], /webhook host/],
    ["webhooks to a name written in another alphabet", [bot({ webhook_hosts: ["hooks.xn--80ak6aa92e.com"] })], /webhook host/],
    ["hosts without subscribing", [person({ webhook_hosts: ["hooks.sample-assistant.com"] })], /does not subscribe/],
    ["no word on where it is connected", [person({ connect_at: undefined })], /not an app/],
    ["a place to connect longer than an address needs to be", [person({ connect_at: `https://sample-assistant.com/${"a".repeat(272)}` })], /not an app/],
    ["a place to connect over plain http", [person({ connect_at: "http://sample-assistant.com/settings/connectors" })], /place to connect/],
    ["a place to connect by pattern", [person({ connect_at: "https://sample-assistant.com/*" })], /place to connect/],
    ["a place to connect with a fragment", [person({ connect_at: "https://sample-assistant.com/settings#connectors" })], /place to connect/],
    ["a place to connect with a name and password in it", [person({ connect_at: "https://loonext.com@sample-assistant.com/settings" })], /place to connect/],
    ["a place to connect at a port", [person({ connect_at: "https://sample-assistant.com:8443/settings" })], /place to connect/],
    ["a place to connect that runs a script", [person({ connect_at: ["javascript", "alert(1)"].join(":") })], /place to connect/],
    ["a place to connect that is not written as a browser sends it", [person({ connect_at: "https://Sample-Assistant.com/settings" })], /place to connect/],
    ["a place to connect at us", [person({ connect_at: "https://app.loonext.com/settings/webhooks" })], /place to connect/],
    ["a place to connect on somebody else's site", [person({ connect_at: "https://attacker.net/settings/connectors" })], /place to connect/],
    ["a place to connect whose name only starts like the maker's", [person({ connect_at: "https://sample-assistant.com.attacker.net/settings" })], /place to connect/],
    ["a place to connect whose name only ends like the maker's", [person({ connect_at: "https://evil-sample-assistant.com/settings" })], /place to connect/],
    ["a place to connect with a question mark, which could carry a second address", [person({ connect_at: "https://sample-assistant.com/settings?next=https://attacker.net/" })], /place to connect/],
    ["a place to connect under a name that is every maker's", [bot({ connect_at: "https://automation.com/apps/loonext" })], /place to connect/],
    ["a place to connect under its maker's, written in another alphabet", [person({ connect_at: "https://xn--80ak6aa92e.sample-assistant.com/settings" })], /place to connect/],
    [
      "a place to connect at the name its maker's names stand under",
      [bot({ maker_hosts: ["connector.sample-automation.com", "hooks.sample-automation.com"], connect_at: "https://sample-automation.com/apps/loonext" })],
      /place to connect/,
    ],
    [
      "a place to connect at a name beside its maker's",
      [bot({ maker_hosts: ["connector.sample-automation.com", "hooks.sample-automation.com"], connect_at: "https://www.sample-automation.com/apps/loonext" })],
      /place to connect/,
    ],
    ["no name of its maker", [person({ maker_hosts: [] })], /not an app/],
    ["no word on who its maker is", [person({ maker_hosts: undefined })], /not an app/],
    ["more names than a maker has", [person({ maker_hosts: ["sample-assistant.com", "a.sample-assistant.com", "b.sample-assistant.com", "c.sample-assistant.com"] })], /not an app/],
    ["the same name of its maker twice", [person({ maker_hosts: ["sample-assistant.com", "sample-assistant.com"] })], /host of its maker twice/],
    ["a maker's name by pattern", [person({ maker_hosts: ["*.sample-assistant.com"] })], /host of its maker/],
    ["a maker's name that is a whole address", [person({ maker_hosts: ["https://sample-assistant.com"] })], /host of its maker/],
    ["a maker's name in capitals", [person({ maker_hosts: ["Sample-Assistant.com"] })], /host of its maker/],
    ["a maker's name rented on somebody else's host", [person({ maker_hosts: ["sample-assistant.github.io"] })], /host of its maker/],
    ["a maker's name that is ours", [person({ maker_hosts: ["loonext.com"] })], /host of its maker/],
    ["a maker's name that is a bare ending", [person({ maker_hosts: ["com"] })], /host of its maker/],
    ["a redirect that is not at its maker's", [person({ redirect_uris: ["https://other-assistant.com/api/mcp/auth_callback"] })], /other-assistant\.com, which is not its maker's/],
    ["a redirect whose name only ends like its maker's", [person({ redirect_uris: ["https://evil-sample-assistant.com/callback"] })], /not its maker's/],
    ["a redirect whose name only starts like its maker's", [person({ redirect_uris: ["https://sample-assistant.com.attacker.net/callback"] })], /not its maker's/],
    ["a maker's name that only ends the name it is sent back to", [bot({ maker_hosts: ["automation.com"] })], /connector\.sample-automation\.com, which is not its maker's/],
    ["a client id that is not at its maker's", [person({ client_id: "https://other-assistant.com/oauth/client.json" })], /other-assistant\.com, which is not its maker's/],
    ["webhooks that do not go to its maker", [bot({ webhook_hosts: ["hooks.other-automation.com"] })], /hooks\.other-automation\.com, which is not its maker's/],
    ["a place to connect on a name rented on somebody else's host", [person({ redirect_uris: ["https://sample-assistant.github.io/callback"], connect_at: "https://sample-assistant.github.io/settings" })], /place to connect/],
    ["a place to connect in look-alike letters", [person({ connect_at: "https://sample-assistаnt.com/settings" })], /place to connect/],
    ["the same app twice", [person(), person()], /listed twice/],
    ["the id our off switch reads as every app", [person({ id: "everything" })], /every app/],
    ["two apps with one client id", [person(), person({ id: "second_assistant", name: "Second" })], /shares its client id/],
    ["two apps whose names read alike", [person(), person({ id: "second_assistant", client_id: "https://second-assistant.com/oauth/client.json", name: "SampIe Assistant" })], /reads like another/],
    ["a name with a line break", [person({ name: "Sample\nAssistant" })], /stray spaces or control/],
    ["a name with a mark that turns the text around", [person({ name: "Sample\u202EAssistant" })], /stray spaces or control/],
    ["our own name", [person({ name: "Loonext" })], /our own name/],
    ["our own name in look-alike letters", [person({ name: "L00next Assistant" })], /our own name/],
  ])("%s", (_name, list, problem) => {
    expect(registeredAppProblems(list).join("; ")).toMatch(problem);
  });
});

describe("where an app is connected", () => {
  it.each([
    ["the name it is sent back to", person()],
    ["a name under its maker's", person({ connect_at: "https://apps.sample-assistant.com/loonext" })],
    ["its maker's name, over the one it is sent back to", bot()],
    ["a name beside the one it is sent back to, under its maker's", bot({ connect_at: "https://www.sample-automation.com/apps/loonext" })],
    ["a second name of its maker", person({ maker_hosts: ["sample-assistant.com", "sample-assistant.ai"], connect_at: "https://sample-assistant.ai/connectors" })],
    ["nowhere, for an app that is not offered", person({ connect_at: null })],
    ["as long as an address may be", person({ connect_at: `https://sample-assistant.com/${"a".repeat(271)}` })],
  ])("may be %s", (_name, app) => {
    expect(registeredAppProblems([app])).toEqual([]);
  });
});

describe("while nobody is registered", () => {
  it("nobody is offered", () => {
    expect(registeredAppsOffered()).toEqual([]);
  });

  it("no client id is a registered app, and nothing is its redirect address", () => {
    expect(REGISTERED_APPS).toHaveLength(0);
    for (const id of [SAMPLE_PERSON_APP.client_id, SAMPLE_BOT.client_id, "", "*", undefined, null, {}, 0]) {
      expect(registeredApp(id)).toBeNull();
      expect(registeredAppRedirects(id, SAMPLE_PERSON_APP.redirect_uris[0])).toBe(false);
      expect(registeredAppWebhookHost(id, SAMPLE_BOT.webhook_hosts[0])).toBe(false);
    }
  });
});

describe("a name as a person reads it", () => {
  it.each([
    ["Zapier", "zapler"],
    ["ZAPIER", "zapler"],
    ["Z a p i e r", "zapler"],
    ["Zap1er", "zapler"],
    ["Zаpier", "zapler"],
    ["Zápier", "zapler"],
    ["Ｚａｐｉｅｒ", "zapler"],
    ["G00gle", "google"],
    ["rnicrosoft", "mlcrosoft"],
    ["Microsoft", "mlcrosoft"],
    ["0penAI", "openal"],
    ["OpenAI", "openal"],
    ["ΟΡΕΝΑΙ", "openal"],
    ["СΗΑΤGΡΤ", "chatgpt"],
    ["ΜICROSOFT", "mlcrosoft"],
    ["Claude3", "claude"],
    ["Studio 54", "studlo"],
    ["12345", ""],
    ["!!!", ""],
    ["---", ""],
  ])("%s reads as %s", (name, skeleton) => {
    expect(appNameSkeleton(name)).toBe(skeleton);
  });
});

describe("names an app of a company's own may not carry", () => {
  it.each([
    "Loonext", "loonext", "LOONEXT", "Loonext Support", "The Loonext team", "L00next", "Loοnext", "Lοοnext bot",
    "Looпext", "Loo next", "MyLoonextApp", "myloonext", "Loonext2", "Loonext!", "|oonext", "LOOnext", "ꓡꓳꓳꓠꓰꓫꓔ",
    "Lou", "LOU", "1ou", "Lou, for Dana", "LOU for Dana", "Lou!",
    "Claude", "claude", "CIaude", "Claude AI", "Claude, for Dana", "claude bot", "Claude 3", "Claude3", "Clɑude",
    "Claude', for Dana", "Claude` for Dana", "Claude's", "CIaude's Plumbing", "ClaudeBot",
    "ChatGPT", "Chat GPT", "chat-gpt helper", "СΗΑΤGΡΤ", "MyChatGPT", "ChatGPTBot", "MyChatGPTBot",
    "OpenAI", "Open AI", "0penAI", "ΟΡΕΝΑΙ", "OpenAI helper", "OpenAIBot", "Anthropic", "Anthropic helper",
    "Zapier", "Zapier Bot", "My Zapier", "Zap1er", "Zаpier", "Ƶapier", "Zɑpier", "myzapier", "1Zapier", "!Zapier", "ꓜꓮꓑꓲꓰꓣ", "ZAPIERBot",
    "\u202EreipaZ", "Zapier\u200B", "Reminders\u200D",
    "Google", "G00gle", "Google Calendar", "Outlook", "Microsoft", "rnicrosoft", "ΜICROSOFT",
    "---", "", "   ", "🙂", "123",
  ])("%j is taken", (name) => {
    expect(isReservedAppName(name)).toBe(true);
  });

  it.each([
    "Booking helper", "Dispatch bot", "Reminders", "Brightside dispatch", "Website form", "Loop", "Zap", "Bot 2",
    "Louise's helper", "Louis", "Lourdes", "Lou's helper", "Chez Lou", "Claudette's reminders", "Claude's Plumbing", "Claudia",
    "Pizza Pierre", "Open Alerts", "Open All Hours", "Open air", "Checkout lookup", "Saloon Extras", "Saloon next door",
    "Philanthropic fund", "Google Sheets sync", "Outlook sync", "Microsoft Teams alerts", "Chat with GPs",
    "Réservations", "Rappels d'été", "Café bot", "Müller Heizung", "Señor Bot", "机器人", "Напоминания",
    "👩\u200D🔧 Dispatch", "Dispatch 🧑🏽\u200D🔧", "Lou's Heating", "Claude’s Plumbing", "MVPs", "HVAC Helper", "ABCPlumbing",
    "Studio 54", "Top 10 leads", "4ever Plumbing", "A1 Heating", "Route 66 helper",
  ])("%j is free", (name) => {
    expect(isReservedAppName(name)).toBe(false);
  });

  it("is taken when it is not text at all", () => {
    for (const name of [undefined, null, 5, {}, ["Booking helper"]]) expect(isReservedAppName(name)).toBe(true);
  });
});

describe("what the floor refuses in the list of reserved names", () => {
  it.each([
    ["nothing at all", undefined],
    ["an empty list", []],
    ["a bare word", ["Loonext"]],
    ["a short name reserved anywhere", [{ name: "Lou", match: "anywhere" }]],
    ["a short name reserved at the start of any word", [{ name: "Lou", match: "word_start" }]],
    ["a name in letters that do not fold", [{ name: "机器人", match: "whole" }]],
    ["a name with a mark that hides", [{ name: "Loonext\u200B", match: "whole" }]],
    ["a name with no letters", [{ name: "123", match: "whole" }]],
    ["a way of matching nobody defined", [{ name: "Loonext", match: "prefix" }]],
  ])("%s", (_name, list) => {
    expect(reservedAppNameProblems(list)).not.toEqual([]);
  });
});
