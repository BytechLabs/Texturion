import { Hono } from "hono";
import { describe, expect, it } from "vitest";

import type { AppEnv } from "../context";
import { appReturnRoutes } from "./app-return";

const app = new Hono<AppEnv>();
app.route("/", appReturnRoutes);

describe("GET /app-return/:app", () => {
  it.each([
    ["android", "com.loonext.android://return"],
    ["ios", "com.loonext.ios://return"],
  ])("opens the %s app, with a link in case the browser waits for a tap", async (name, link) => {
    const response = await app.request(`/app-return/${name}`);
    expect(response.status).toBe(200);
    const page = await response.text();
    expect(page).toContain(`content="0; url=${link}"`);
    expect(page).toContain(`<a href="${link}">Back to Loonext</a>`);
  });

  it("speaks French to a phone in French", async () => {
    const response = await app.request("/app-return/ios", { headers: { "Accept-Language": "fr-CA,fr;q=0.9" } });
    await expect(response.text()).resolves.toContain("Retour à Loonext");
  });

  it.each(["web", "constructor", "https:"])("knows no app called %s", async (name) => {
    const response = await app.request(`/app-return/${encodeURIComponent(name)}`);
    expect(response.status).toBe(404);
  });
});
