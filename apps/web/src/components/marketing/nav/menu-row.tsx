import { SiteLink } from "@/components/marketing/site-link";

import type { NavItem } from "../nav-links";

export function MenuRow({ item, onNavigate }: { item: NavItem; onNavigate: () => void }) {
  return (
    <SiteLink href={item.href} className="frn-page frn-focus" onNavigate={onNavigate}>
      {item.icon && <item.icon size={22} strokeWidth={1.7} aria-hidden />}
      <span>
        <strong>{item.label}</strong>
        {item.description && <small>{item.description}</small>}
      </span>
    </SiteLink>
  );
}
