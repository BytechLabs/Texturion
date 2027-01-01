"use client";

import Link from "next/link";
import { createContext, useContext } from "react";
import type { ComponentProps, ReactNode } from "react";

import { absoluteUrl, LIVE_ROUTES } from "@/lib/marketing/site";

import { useMarketingPath } from "./use-marketing-path";

const OnBlog = createContext(false);

/**
 * One static article can be served on both domains. Resolve links to the
 * main site before Next tries to prefetch them through a cross-origin
 * redirect. The layout knows the route even when the blog is served at /.
 */
export function SiteLinks({ children }: { children: ReactNode }) {
  const path = useMarketingPath();
  const blog = Boolean(process.env.NEXT_PUBLIC_BLOG_ORIGIN) && isBlog(path);
  return <OnBlog.Provider value={blog}>{children}</OnBlog.Provider>;
}

function isBlog(path: string | null) {
  return path !== null && (path === LIVE_ROUTES.blog || path.startsWith(`${LIVE_ROUTES.blog}/`));
}

type SiteLinkProps = Omit<ComponentProps<typeof Link>, "href"> & { href: string };

export function SiteLink({ href, ...props }: SiteLinkProps) {
  const onBlog = useContext(OnBlog);
  const leavesBlog = onBlog && href.startsWith("/") && !href.startsWith("//") && !isBlog(href);
  return <Link href={leavesBlog ? absoluteUrl(href) : href} {...props} />;
}
