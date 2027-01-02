// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { NotMePage } from "./not-me-page";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const link = { locale: "en", company_name: "Harbour Plumbing", is_closed: false, stopped_until: null };

it("changes nothing until it is pressed, then says until when", async () => {
  const request = vi.fn(async () => Response.json({ ...link, stopped_until: "December 31 at 3:20 p.m." }));
  vi.stubGlobal("fetch", request);
  render(<NotMePage token="abc" link={link} />);
  expect(screen.getByRole("heading").textContent).toBe("Stop changes to Harbour Plumbing?");
  expect(request).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: "Stop changes" }));
  expect(request).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/\/not-me\/abc$/), { method: "POST" });
  const stopped = await screen.findByRole("heading", { name: "Changes are stopped until December 31 at 3:20 p.m." });
  await waitFor(() => expect(stopped).toBe(document.activeElement));
  expect(screen.getByRole("link", { name: "Choose a new password" }).getAttribute("href")).toBe("/reset-password");
  expect(screen.getByRole("link", { name: "support@loonext.com" }).getAttribute("href")).toBe("mailto:support@loonext.com");
  expect(screen.queryByRole("button")).toBeNull();
});

it("can be pressed again when it didn't finish", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 500 })));
  render(<NotMePage token="abc" link={link} />);
  fireEvent.click(screen.getByRole("button"));
  expect((await screen.findByRole("alert")).textContent).toBe("That didn't finish. Try again.");
  expect(screen.getByRole("button").hasAttribute("disabled")).toBe(false);
});

it("says so when the link is old, before and after the press", async () => {
  render(<NotMePage token="abc" link={null} />);
  expect(screen.getByRole("heading").textContent).toBe("This link doesn't work any more");
  cleanup();

  vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 404 })));
  render(<NotMePage token="abc" link={link} />);
  fireEvent.click(screen.getByRole("button"));
  await screen.findByText("This link doesn't work any more");
  expect(screen.queryByRole("button")).toBeNull();
});

it("doesn't promise texts and calls to a closed workspace", () => {
  render(<NotMePage token="abc" link={{ ...link, locale: "fr-CA", is_closed: true }} />);
  expect(screen.getByText(/reste fermé/)).toBeDefined();
  expect(screen.queryByText(/continuent d’arriver/)).toBeNull();
});

it("doesn't call a link old when our server didn't answer", () => {
  render(<NotMePage token="abc" link="down" />);
  expect(screen.getByRole("heading").textContent).toBe("This page didn't load");
  expect(screen.getByRole("button", { name: "Try again" })).toBeDefined();
});
