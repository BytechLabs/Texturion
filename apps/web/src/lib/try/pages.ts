/** The pages that work in the sample business. The others say that they come with a workspace. */
const PAGES = ["/for-you", "/lou", "/inbox", "/calls", "/tasks", "/contacts", "/trash"];

export const isInSample = (pathname: string): boolean => PAGES.some((page) => pathname === page || pathname.startsWith(`${page}/`));
