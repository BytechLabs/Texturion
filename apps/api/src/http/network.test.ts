import { describe, expect, it } from "vitest";

import { networkOf } from "./network";

describe(networkOf, () => {
  it("keeps an IPv4 address, however it is written", () => {
    expect(networkOf("203.0.113.7")).toBe("203.0.113.7");
    expect(networkOf("::ffff:203.0.113.7")).toBe("203.0.113.7");
  });

  it("counts one IPv6 /64 as one caller", () => {
    const home = "2001:db8:1:2::/64";
    expect(networkOf("2001:db8:1:2::1")).toBe(home);
    expect(networkOf("2001:0DB8:0001:0002:aaaa:bbbb:cccc:dddd")).toBe(home);
    expect(networkOf("2001:db8:1:3::1")).not.toBe(home);
  });

  it("fills in the zeros a short address leaves out", () => {
    expect(networkOf("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(networkOf("2001:db8::1:2:3:4:5")).toBe("2001:db8:0:1::/64");
    expect(networkOf("::1")).toBe("0:0:0:0::/64");
  });

  it("keeps an address nobody can read", () => {
    expect(networkOf("unknown")).toBe("unknown");
    expect(networkOf("not:an:address")).toBe("not:an:address");
  });
});
