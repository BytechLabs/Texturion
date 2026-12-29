/** @vitest-environment happy-dom */
import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { inboxExample } from "@/i18n/marketing/inbox-example";
import { screenControls } from "@/i18n/marketing/screens";
import { ProductScreen } from "./product-screen";

afterEach(cleanup);

describe.each(["en", "fr-CA"] as const)("product images in %s", (locale) => {
  const words = screenControls[locale];
  const alt = inboxExample[locale].desktop;
  const name = locale === "fr-CA" ? "inbox-desktop-fr" : "inbox-desktop";
  const capture = <ProductScreen name={name} alt={alt} locale={locale} />;

  it("links to the original-size image and restores focus after inspecting it", () => {
    const ui = render(capture);
    const link = ui.getByRole("link", { name: `${words.view} ${alt}` });
    const src = `/site/screens/${name}.webp`;
    expect(link.getAttribute("href")).toBe(src);
    expect(within(link).getByRole("img").getAttribute("loading")).toBe("lazy");
    link.focus();
    fireEvent.click(link);
    const dialog = within(ui.getByRole("dialog", { name: alt }));
    expect(dialog.getByAltText(alt).getAttribute("src")).toBe(src);
    fireEvent.click(dialog.getByRole("button", { name: words.zoom }));
    expect(dialog.getByRole("button", { name: words.fit }).style.width).toBe("1920px");
    fireEvent.click(dialog.getByRole("button", { name: words.fit }));
    expect(dialog.getByRole("button", { name: words.zoom }).dataset.zoom).toBe("false");
    fireEvent.click(dialog.getByRole("button", { name: words.close }));
    expect(ui.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(link);
  });

  it("explains a slow enlargement without flashing a message on fast loads", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const complete = vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(false);
    try {
      const ui = render(capture);
      fireEvent.click(ui.getByRole("link"));
      const dialog = within(ui.getByRole("dialog"));
      const status = dialog.getByRole("status");
      act(() => { vi.advanceTimersByTime(749); });
      expect(status.textContent).toBe("");
      act(() => { vi.advanceTimersByTime(1); });
      expect(status.textContent).toBe(words.loading);
      complete.mockReturnValue(true);
      fireEvent.load(dialog.getByAltText(alt));
      expect(status.textContent).toBe("");
      fireEvent.click(dialog.getByRole("button", { name: words.close }));
      fireEvent.click(ui.getByRole("link"));
      act(() => { vi.advanceTimersByTime(1000); });
      expect(ui.getByRole("status").textContent).toBe("");
    } finally {
      complete.mockRestore();
      vi.useRealTimers();
    }
  });

  it("keeps the description and retries a failed image in place", () => {
    const ui = render(capture);
    const image = ui.getByRole("img", { name: alt });
    const link = ui.getByRole("link");
    expect(image.parentElement?.style.aspectRatio.replaceAll(" ", "")).toBe("1920/1140");
    fireEvent.error(image);
    expect(link.getAttribute("aria-haspopup")).toBeNull();
    expect(link.getAttribute("href")).toBe(image.getAttribute("src"));
    expect(within(link).getByText(alt)).not.toBeNull();
    fireEvent.click(within(link).getByText(words.retry));
    expect(ui.queryByRole("dialog")).toBeNull();
    const retry = ui.getByRole("img", { name: alt });
    expect(retry).not.toBe(image);
    expect(retry.getAttribute("src")).toBe(`/site/screens/${name}.webp?retry=1`);
    expect(retry.getAttribute("loading")).toBe("eager");
    expect(link.getAttribute("aria-haspopup")).toBe("dialog");

    // A second failure must wait for another click. The viewer then uses
    // the recovered image, not the browser's original cached failure.
    fireEvent.error(retry);
    expect(within(link).queryByRole("img")).toBeNull();
    fireEvent.click(within(link).getByText(words.retry));
    const recovered = `/site/screens/${name}.webp?retry=2`;
    expect(link.getAttribute("href")).toBe(recovered);
    expect(within(link).getByRole("img").getAttribute("src")).toBe(recovered);
    fireEvent.click(link);
    expect(within(ui.getByRole("dialog")).getByAltText(alt).getAttribute("src")).toBe(recovered);
  });
});
