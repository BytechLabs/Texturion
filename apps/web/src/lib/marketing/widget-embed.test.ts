/**
 * @vitest-environment happy-dom
 */
/**
 * #232 — the embed script, loaded the way a visitor's browser loads it.
 *
 * The real verification for this file happened in a browser, against a
 * deliberately hostile host theme (`button { width:100% !important; background:
 * red !important; font-size:40px !important }`) — the launcher rendered 87px
 * wide, in our ink, at 15px, with no border, because a shadow root is the only
 * mechanism that keeps a WordPress theme out.
 *
 * jsdom cannot reproduce that: it does not do cascade isolation, so asserting
 * it here would assert nothing. What it CAN hold is the half that is behaviour
 * rather than paint — and that half is the accessibility contract, which is
 * exactly the part that decays silently when somebody edits the script later.
 */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SOURCE = readFileSync("public/widget.js", "utf8");

function mount(attrs: Record<string, string> = {}): ShadowRoot {
  document.body.innerHTML = "";
  mountInHead(attrs);
  const host = document.querySelector("[data-loonext-widget]");
  return (host as HTMLElement).shadowRoot!;
}

function mountInHead(attrs: Record<string, string> = {}): void {
  const script = document.createElement("script");
  script.src = "https://app.loonext.com/widget.js";
  script.dataset.key = "11111111-1111-4111-8111-111111111111";
  for (const [name, value] of Object.entries(attrs)) {
    script.setAttribute(name, value);
  }
  document.head.append(script);
  // `document.currentScript` is null outside real script evaluation, so it is
  // stubbed to the tag we just added — which is what the browser would report.
  Object.defineProperty(document, "currentScript", {
    value: script,
    configurable: true,
  });
  new Function(SOURCE)();
}

describe("the embed", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("mounts into a shadow root rather than the host page", () => {
    // Not a style assertion — a structural one. Everything the widget draws has
    // to be inside the root, or a host theme reaches it.
    const root = mount();
    expect(root).not.toBeNull();
    expect(document.body.querySelector("button")).toBeNull();
    expect(root.querySelector(".launch")).not.toBeNull();
  });

  it("says so loudly when the snippet was pasted without its key", () => {
    // The one error worth a console line: the widget would otherwise fail
    // silently on every page of somebody's site.
    document.body.innerHTML = "";
    const script = document.createElement("script");
    script.src = "https://app.loonext.com/widget.js";
    document.head.append(script);
    Object.defineProperty(document, "currentScript", {
      value: script,
      configurable: true,
    });
    const errors: unknown[] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => errors.push(args[0]);
    try {
      new Function(SOURCE)();
    } finally {
      console.error = original;
    }
    expect(String(errors[0])).toContain("data-key");
    expect(document.querySelector("[data-loonext-widget]")).toBeNull();
  });

  it("is a real dialog: opens, announces itself, and takes focus", () => {
    const root = mount();
    const launcher = root.querySelector<HTMLButtonElement>(".launch")!;
    const panel = root.querySelector<HTMLElement>(".panel")!;

    expect(panel.hidden).toBe(true);
    expect(launcher.getAttribute("aria-expanded")).toBe("false");

    launcher.click();

    expect(panel.hidden).toBe(false);
    expect(launcher.getAttribute("aria-expanded")).toBe("true");
    // Its words are the panel's heading now.
    expect(launcher.hidden).toBe(true);
    expect(panel.getAttribute("role")).toBe("dialog");
    expect(panel.getAttribute("aria-modal")).toBe("true");
    // NAMED. `role="dialog"` with no accessible name announces itself as
    // "dialog" and nothing else — axe's `aria-dialog-name`, serious, and the
    // one violation the browser audit found on the expanded panel. The heading
    // it points at was already there; nothing pointed at it.
    expect(panel.getAttribute("aria-labelledby")).toBe("lx-title");
    expect(root.querySelector("#lx-title")).not.toBeNull();
    // The first thing a keyboard or screen-reader user needs is to BE in the
    // dialog they just opened.
    expect((root.activeElement as HTMLElement)?.id).toBe("lx-name");
  });

  it("returns focus to the launcher on Escape", () => {
    // A dialog that drops focus on the body leaves a keyboard user at the top
    // of the page with no idea what happened.
    const root = mount();
    const launcher = root.querySelector<HTMLButtonElement>(".launch")!;
    const panel = root.querySelector<HTMLElement>(".panel")!;

    launcher.click();
    panel.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));

    expect(panel.hidden).toBe(true);
    expect(root.activeElement).toBe(launcher);
  });

  it("traps Tab inside the dialog", () => {
    // Without this, Tab walks out of the dialog into the host page's own links
    // behind it — silently, for a screen-reader user.
    const root = mount();
    const launcher = root.querySelector<HTMLButtonElement>(".launch")!;
    const panel = root.querySelector<HTMLElement>(".panel")!;
    launcher.click();

    const last = root.querySelector<HTMLElement>(".by a")!;
    last.focus();
    panel.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }),
    );

    expect(root.activeElement).toBe(root.querySelector(".close"));
  });

  describe("asking for the code", () => {
    const answers: { status: number; body: unknown }[] = [];
    const sent: { url: string; body: Record<string, unknown> }[] = [];

    beforeEach(() => {
      answers.length = 0;
      sent.length = 0;
      vi.stubGlobal("fetch", (url: string, init: { body: string }) => {
        sent.push({ url, body: JSON.parse(init.body) as Record<string, unknown> });
        const answer = answers.shift()!;
        return Promise.resolve(Response.json(answer.body, { status: answer.status }));
      });
    });
    afterEach(() => { vi.unstubAllGlobals(); });

    async function submit(root: ShadowRoot) {
      root.querySelector("form")!.dispatchEvent(new Event("submit", { cancelable: true }));
      const frame = root.querySelector("iframe");
      if (frame) {
        window.dispatchEvent(new MessageEvent("message", {
          origin: "https://app.loonext.com",
          source: frame.contentWindow,
          data: { type: "loonext-widget-captcha", token: "token" },
        }));
      }
      await new Promise((resolve) => { setTimeout(resolve, 0); });
    }
    const field = (root: ShadowRoot, id: string) => root.querySelector<HTMLInputElement>(id)!;
    const problem = (root: ShadowRoot) => root.querySelector(".err")!.textContent;

    it("asks for the message before it texts anybody", async () => {
      const root = mount();
      root.querySelector<HTMLButtonElement>(".launch")!.click();
      field(root, "#lx-phone").value = "604 555 0149";

      await submit(root);

      expect(sent).toHaveLength(0);
      expect(problem(root)).toBe("Tell us how we can help.");
      expect((root.activeElement as HTMLElement).id).toBe("lx-msg");
      expect(field(root, "#lx-msg").getAttribute("maxlength")).toBe("1000");
    });

    it("lets a mistyped number be put right, with the message still there", async () => {
      const root = mount();
      root.querySelector<HTMLButtonElement>(".launch")!.click();
      field(root, "#lx-phone").value = "604 555 0148";
      field(root, "#lx-msg").value = "Burst pipe";
      answers.push(
        { status: 202, body: { verificationId: "first" } },
        { status: 403, body: { error: { code: "forbidden", message: "x" } } },
        { status: 202, body: { verificationId: "second" } },
        { status: 200, body: { ok: true } },
      );
      await submit(root);
      expect(root.querySelector(".sub")!.textContent).toContain("604\u00A0555\u00A00148");

      field(root, "#lx-code").value = "111111";
      await submit(root);
      expect(problem(root)).toBe("That code did not work. Check it, or get a new one.");

      root.querySelector<HTMLButtonElement>(".again")!.click();
      expect(problem(root)).toBe("");
      expect((root.activeElement as HTMLElement).id).toBe("lx-phone");
      expect(field(root, "#lx-msg").value).toBe("Burst pipe");
      field(root, "#lx-phone").value = "604 555 0149";
      await submit(root);
      field(root, "#lx-code").value = "222222";
      await submit(root);

      expect(sent.at(-1)!.body).toMatchObject({ verificationId: "second", code: "222222", message: "Burst pipe" });
      expect(root.querySelector("form")!.hidden).toBe(true);
      expect(root.querySelector("h2")!.textContent).toBe("Sent");
      expect(root.querySelector(".sub")!.textContent).toBe("We will text you back on 604\u00A0555\u00A00149. Have a photo? Text it to the number your code came from.");
      expect(root.activeElement).toBe(root.querySelector(".close"));

      // Opened again, it is ready for another message.
      root.querySelector<HTMLButtonElement>(".close")!.click();
      root.querySelector<HTMLButtonElement>(".launch")!.click();
      expect(root.querySelector("form")!.hidden).toBe(false);
      expect(field(root, "#lx-msg").value).toBe("");
      expect(field(root, "#lx-phone").value).toBe("604 555 0149");
    });

    it("goes back to the code on its way instead of asking for another within a minute", async () => {
      const root = mount();
      root.querySelector<HTMLButtonElement>(".launch")!.click();
      field(root, "#lx-phone").value = "604 555 0149";
      field(root, "#lx-msg").value = "Burst pipe";
      answers.push({ status: 202, body: { verificationId: "first" } });
      await submit(root);

      root.querySelector<HTMLButtonElement>(".again")!.click();
      field(root, "#lx-phone").value = "(604) 555-0149";
      await submit(root);

      expect(sent).toHaveLength(1);
      expect(problem(root)).toBe("");
      expect(root.querySelector(".sub")!.textContent).toBe("We just texted 604\u00A0555\u00A00149. It can take a minute.");
      expect((root.activeElement as HTMLElement).id).toBe("lx-code");
    });

    it("never shows the visitor what a failed spam check is called", async () => {
      const root = mount({ "data-lang": "fr-CA" });
      root.querySelector<HTMLButtonElement>(".launch")!.click();
      field(root, "#lx-phone").value = "604 555 0149";
      field(root, "#lx-msg").value = "Fuite";
      answers.push({ status: 422, body: { error: { code: "validation_failed", message: "Captcha token is required." } } });
      await submit(root);
      expect(problem(root)).toBe("Ça n'a pas fonctionné. Réessayez dans un moment.");
    });
  });

  it("keeps the honeypot reachable by a bot and invisible to a person", () => {
    // Off-screen rather than `display:none`: some bots skip hidden fields, and
    // the entire point is that they fill this one in.
    const root = mount();
    const honeypot = root.querySelector<HTMLInputElement>(".hp input")!;
    expect(honeypot).not.toBeNull();
    expect(honeypot.getAttribute("tabindex")).toBe("-1");
    expect(SOURCE).toContain("left:-9999px");
    expect(SOURCE).not.toContain(".hp{display:none");
  });

  it("writes on the business's own colour in whichever of black and white reads well", () => {
    const launchRule = (accent?: string) =>
      /\.launch\{[^}]*\}/.exec(
        mount(accent === undefined ? {} : { "data-accent": accent }).querySelector("style")!.textContent,
      )![0];
    expect(launchRule()).toContain("background:#1f2421;color:#fff");
    expect(launchRule("#2e7d32")).toContain("background:#2e7d32;color:#fff");
    // White on orange is 2.6 to 1, and on yellow nobody could read it at all.
    expect(launchRule("#f57c00")).toContain("background:#f57c00;color:#000");
    expect(launchRule("#ffeb3b")).toContain("background:#ffeb3b;color:#000");
  });

  it("stands in the corner the business picked", () => {
    expect(mount().querySelector("style")!.textContent).toContain("bottom:20px;right:20px");
    expect(mount({ "data-side": "left" }).querySelector("style")!.textContent).toContain("bottom:20px;left:20px");
  });

  it("waits for the page when it was put in the head without defer", () => {
    const { body } = document;
    body.remove();
    try {
      mountInHead();
      expect(document.querySelector("[data-loonext-widget]")).toBeNull();
    } finally {
      document.documentElement.append(body);
    }
    document.dispatchEvent(new Event("DOMContentLoaded"));
    expect(document.body.querySelector("[data-loonext-widget]")).not.toBeNull();
  });

  it("carries the mark, in the panel and never on the bubble", () => {
    // #232's acquisition loop: a small mark on our customers' sites, in front
    // of their customers, who are often small business owners themselves.
    //
    // The PLACEMENT is the rule worth pinning. The collapsed bubble sits on
    // somebody else's homepage all day; a badge riding on it is our
    // advertising in their layout, and the first thing an owner would ask us
    // to remove. In the panel it is seen only by a visitor who has already
    // decided to text them.
    const root = mount();
    const launcher = root.querySelector<HTMLButtonElement>(".launch")!;
    expect(launcher.textContent).not.toMatch(/loonext/i);

    const mark = root.querySelector<HTMLAnchorElement>(".by a")!;
    expect(mark).not.toBeNull();
    expect(mark.textContent).toBe("Powered by Loonext");
    expect(mark.closest(".panel")).not.toBeNull();
    // A plain link and nothing else: no beacon, no pixel, and no id. `ref`
    // says which surface sent them and carries nothing about the person.
    expect(mark.getAttribute("href")).toBe("https://loonext.com/?ref=widget");
    // `noopener` because it opens a new tab. NOT `noreferrer`, which would
    // throw away the one thing this link exists to tell us.
    expect(mark.getAttribute("rel")).toBe("noopener");
  });

  it("is plain ASCII, so a page that isn't UTF-8 still reads its accents right", () => {
    expect(/^[\0-\u007F]*$/.test(SOURCE)).toBe(true);
    expect(mount({ "data-lang": "fr-CA" }).querySelector(".launch")!.textContent).toBe("Écrivez-nous");
  });

  it("stays inside its size budget", () => {
    // #232: under 15KB, on somebody else's site, competing with their own
    // scripts for a visitor's connection.
    expect(Buffer.byteLength(SOURCE)).toBeLessThan(15 * 1024);
  });
});
