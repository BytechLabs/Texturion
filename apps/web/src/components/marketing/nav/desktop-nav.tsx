"use client";

import { SiteLink } from "@/components/marketing/site-link";

import type { NavItem, NavMenu } from "../nav-links";
import { MegaMenu } from "./mega-menu";

export function DesktopNav({ menus, pricingLink }: { menus: NavMenu[]; pricingLink: NavItem }) {
  return (
    <ul className="frn-primary relative hidden items-center min-[60rem]:flex">
      {[menus[0], pricingLink].map((entry) => (
        <li key={entry.label}>
          {"items" in entry ? (
            <MegaMenu menu={entry} />
          ) : (
            <SiteLink href={entry.href} className="frn-link frn-focus">
              {entry.label}
            </SiteLink>
          )}
        </li>
      ))}
    </ul>
  );
}
