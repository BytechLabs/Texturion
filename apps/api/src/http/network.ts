/**
 * The caller for a limit: an IPv4 address, or the /64 of an IPv6 address.
 *
 * One household or phone is given a whole /64, so that is one caller.
 */
export function networkOf(ip: string): string {
  if (!ip.includes(":")) return ip;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) return mapped[1];
  let address: string;
  try {
    address = new URL(`http://[${ip}]`).hostname.slice(1, -1);
  } catch {
    return ip;
  }
  const [head, tail] = address.split("::");
  const groups = head === "" ? [] : head.split(":");
  if (tail !== undefined) {
    const after = tail === "" ? 0 : tail.split(":").length;
    while (groups.length + after < 8) groups.push("0");
    groups.push(...tail.split(":").slice(0, after));
  }
  return `${groups.slice(0, 4).join(":")}::/64`;
}
