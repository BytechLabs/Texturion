"use client";

import { ArrowRight, Globe, Menu, X } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import { SiteLink } from "@/components/marketing/site-link";
import { CountrySelector, useCountry } from "@/components/marketing/country";
import { navCopy } from "@/i18n/marketing/nav";
import type { NavCopyLocale } from "@/i18n/marketing/nav";
import { appLink } from "@/lib/marketing/site";
import { localizedPath } from "@/lib/marketing/translated-pages";

import { contactLinkFor, LOGIN_HREF, navMenusFor, pricingLinkFor, SIGNUP_HREF } from "./nav-links";
import { DesktopNav } from "./nav/desktop-nav";
import style from "./nav/directory.module.css";
import { MobileNav } from "./nav/mobile-nav";
import { NavCss } from "./nav/nav-css";
import { showDialog } from "./show-dialog";
import { useMarketingPath } from "./use-marketing-path";

function Region({ locale }: { locale: NavCopyLocale }) {
  const copy = navCopy(locale);
  const { country } = useCountry();
  const label = country === "us" ? copy.countryUS : copy.countryCanada;
  const short = country === "us" ? copy.countryUSShort : "CA";
  const [open, setOpen] = useState(false);
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus({ preventScroll: true });
    function dismiss(event: Event) {
      const { target } = event;
      if (target instanceof Node && !trigger.current?.contains(target) && !panel.current?.contains(target)) {
        setOpen(false);
      }
    }
    function escape(event: globalThis.KeyboardEvent) {
      if (event.key !== "Escape") return;
      setOpen(false);
      trigger.current?.focus({ preventScroll: true });
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="frn-link frn-focus"
        aria-label={`${short} (${label}), ${copy.countryLabel}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
      >
        <Globe size={18} strokeWidth={1.6} aria-hidden />
        {short}
      </button>
      {open && (
        <div
          ref={panel}
          id={id}
          role="dialog"
          aria-label={copy.countryLabel}
          className="fr-card absolute top-full left-1/2 z-50 mt-3 w-max max-w-[95vw] -translate-x-1/2 p-4"
        >
          <p className="mb-3 text-center font-medium">{copy.countryLabel}</p>
          <CountrySelector locale={locale} fullLabels />
        </div>
      )}
    </>
  );
}

export function Nav({ locale = "en" }: { locale?: NavCopyLocale } = {}) {
  const copy = navCopy(locale);
  const home = localizedPath("/", locale);
  // Position the header before the first chunk of the page arrives.
  const onHome = useMarketingPath() === home;
  const [mobileOpen, setMobileOpen] = useState(false);

  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();

  useLayoutEffect(() => {
    const menu = dialog.current;
    if (!mobileOpen || !menu) return;
    const close = showDialog(menu, trigger.current);
    const controls = menu.querySelectorAll<HTMLElement>("nav :is(a, button)");
    Array.from(controls).find((item) => item.getClientRects().length > 0)?.focus({ preventScroll: true });
    return close;
  }, [mobileOpen]);

  const localize = <T extends { href: string }>(item: T): T => ({
    ...item,
    href: localizedPath(item.href, locale),
  });
  const links = {
    menus: navMenusFor(copy).map((menu) => ({
      ...menu,
      items: menu.items.map(localize),
    })),
    pricingLink: localize(pricingLinkFor(copy)),
  };
  const wordmark = (
    <SiteLink
      href={home}
      prefetch={false}
      aria-label={copy.homeAria}
      className="frn-wordmark frn-focus"
      onClick={() => setMobileOpen(false)}
    >
      Lo<span>o</span>next
    </SiteLink>
  );

  return (
    <>
      <header
        className="frn-bar sticky top-0 z-40 bg-[color:var(--fr-ground)]"
        data-home={onHome ? "" : undefined}
      >
        <NavCss />
        <a href="#content" className="frn-skip">
          {copy.skipToContent}
        </a>
        <nav aria-label={copy.ariaPrimary} className="frn-width flex items-center">
          {wordmark}
          <DesktopNav {...links} />
          <div className="frn-actions ml-auto flex items-center">
            <div className="frn-region relative hidden md:flex">
              <Region locale={locale} />
            </div>
            <SiteLink href={appLink(LOGIN_HREF, locale)} className="frn-link frn-focus">
              {copy.logIn}
            </SiteLink>
            <SiteLink href={appLink(SIGNUP_HREF, locale)} className="frn-cta frn-focus hidden sm:inline-flex">
              {copy.ctaPrimary}
              <ArrowRight size={19} strokeWidth={1.75} aria-hidden />
            </SiteLink>
            <noscript>
              <a className="frn-link frn-focus" href="#site-links" aria-label={copy.openMenu}>
                <Menu size={24} aria-hidden />
              </a>
            </noscript>
            <button
              ref={trigger}
              type="button"
              aria-label={copy.openMenu}
              aria-haspopup="dialog"
              aria-expanded={mobileOpen}
              aria-controls={mobileOpen ? id : undefined}
              className="frn-menu frn-focus -mr-2 inline-flex size-11 items-center justify-center rounded-full"
              onClick={() => setMobileOpen(true)}
            >
              <svg aria-hidden="true" viewBox="0 0 32 16" width="30" height="16" stroke="currentColor" strokeWidth="2">
                <path d="M0 3h32" />
                <path d="M0 13h32" />
              </svg>
            </button>
          </div>
        </nav>
      </header>
      {mobileOpen && (
        <dialog
          ref={dialog}
          id={id}
          className={`frn-sheet ${style.sheet}`}
          aria-modal="true"
          aria-label={copy.menuTitle}
          aria-describedby={`${id}-description`}
          lang={locale}
          onCancel={() => setMobileOpen(false)}
        >
          <div className={style.top}>{wordmark}</div>
          <p className="sr-only" id={`${id}-description`}>{copy.mobileDescription}</p>
          <MobileNav
            {...links}
            onNavigate={() => setMobileOpen(false)}
            contactLink={localize(contactLinkFor(copy))}
            locale={locale}
          />
          <button type="button" aria-label={copy.closeMenu} onClick={() => setMobileOpen(false)}>
            <X aria-hidden />
          </button>
        </dialog>
      )}
    </>
  );
}
