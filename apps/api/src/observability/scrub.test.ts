import { describe, expect, it } from "vitest";

import { loggedPath } from "./scrub";

const TOKEN = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-AbCdE";

describe(loggedPath, () => {
  it.each([
    `/calendar/${TOKEN}/schedule.ics`,
    `/photos/${TOKEN}`,
    `/pay/${TOKEN}`,
    `/q/${TOKEN}/accept`,
  ])("keeps the link's secret out of %s", (path) => {
    const logged = loggedPath(`https://api.loonext.com${path}?signature=${TOKEN}`);
    expect(logged).not.toContain(TOKEN);
    expect(logged.split("/")[1]).toBe(path.split("/")[1]);
  });

  it("keeps an ordinary route readable", () => {
    expect(loggedPath("https://api.loonext.com/v1/conversations?q=dana")).toBe("/v1/conversations");
  });
});
