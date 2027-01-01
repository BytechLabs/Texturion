"use client";

import { ArrowUpRight, Plus } from "lucide-react";
import { useId, useState } from "react";

import { CountrySelector } from "@/components/marketing/country";
import { LanguageSwitch } from "@/components/marketing/language-switch";
import { SiteLink } from "@/components/marketing/site-link";
import { navCopy } from "@/i18n/marketing/nav";
import type { NavCopyLocale } from "@/i18n/marketing/nav";
import { appLink } from "@/lib/marketing/site";

import { LOGIN_HREF, SIGNUP_HREF } from "../nav-links";
import type { NavItem, NavMenu } from "../nav-links";
import style from "./directory.module.css";

function DirectoryGroup({ menu, onNavigate }: { menu: NavMenu; onNavigate: () => void }) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  return (
    <div className={style.group}>
      <h3>
        <span>{menu.label}</span>
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setExpanded(!expanded)}
        >
          {menu.label}
          <Plus size={26} strokeWidth={1.65} aria-hidden />
        </button>
      </h3>
      <ul id={id} data-open={expanded}>
        {menu.items.map((item) => (
          <li key={item.href}>
            <SiteLink className="frn-focus" href={item.href} onClick={onNavigate}>
              {item.label}
              <ArrowUpRight strokeWidth={1.8} size={21} aria-hidden />
            </SiteLink>
          </li>
        ))}
      </ul>
    </div>
  );
}

// One reading order, exposed as a directory on wide screens and
// disclosures on small ones. The dialog owns focus and Escape.
export function MobileNav({
  onNavigate,
  menus,
  pricingLink,
  contactLink,
  locale,
}: {
  onNavigate: () => void;
  menus: NavMenu[];
  pricingLink: NavItem;
  contactLink: NavItem;
  locale: NavCopyLocale;
}) {
  const copy = navCopy(locale);
  function direct(entry: NavItem) {
    return (
      <SiteLink href={entry.href} onClick={onNavigate} className={`frn-focus ${style.direct}`}>
        {entry.label}
        <ArrowUpRight size={27} strokeWidth={1.7} aria-hidden />
      </SiteLink>
    );
  }
  return (
    <div className={style.body}>
      <div className={style.scroll}>
        <nav className={style.directory} aria-label={copy.ariaPrimary}>
          <DirectoryGroup menu={menus[0]} onNavigate={onNavigate} />
          <DirectoryGroup menu={menus[1]} onNavigate={onNavigate} />
          <div className={style.other}>
            {direct(pricingLink)}
            {direct(contactLink)}
            <DirectoryGroup menu={menus[2]} onNavigate={onNavigate} />
          </div>
        </nav>
        <div className={style.settings}>
          <p>{copy.countryLabel}</p>
          <CountrySelector locale={locale} fullLabels />
          <LanguageSwitch />
        </div>
      </div>
      <div className={style.actions}>
        <SiteLink href={appLink(LOGIN_HREF, locale)} onClick={onNavigate} className="frn-link frn-focus">
          {copy.logIn}
        </SiteLink>
        <SiteLink
          href={appLink(SIGNUP_HREF, locale)}
          onClick={onNavigate}
          className="frn-cta frn-focus inline-flex"
        >
          {copy.ctaPrimary}
          <ArrowUpRight size={22} strokeWidth={1.8} aria-hidden />
        </SiteLink>
      </div>
    </div>
  );
}
