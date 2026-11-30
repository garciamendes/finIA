import { describe, expect, it } from "vitest";
import { canRemovePasskey, countLoginMethods, defaultPasskeyName } from "./login-methods";

describe("login methods", () => {
  it("counts email code as a method", () => {
    expect(countLoginMethods({ emailCode: true, passkeys: 0 })).toBe(1);
    expect(countLoginMethods({ emailCode: true, passkeys: 2 })).toBe(3);
  });

  it("allows removing a passkey while email code remains", () => {
    expect(canRemovePasskey({ emailCode: true, passkeys: 1 })).toBe(true);
  });

  it("blocks removing the last login method", () => {
    expect(canRemovePasskey({ emailCode: false, passkeys: 1 })).toBe(false);
    expect(canRemovePasskey({ emailCode: false, passkeys: 2 })).toBe(true);
  });

  it("cannot remove a passkey that does not exist", () => {
    expect(canRemovePasskey({ emailCode: true, passkeys: 0 })).toBe(false);
  });

  it.each([
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", "iPhone"],
    ["Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)", "iPad"],
    ["Mozilla/5.0 (Linux; Android 15; Pixel 9)", "Android"],
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5)", "Mac"],
    ["Mozilla/5.0 (Windows NT 10.0; Win64; x64)", "Windows"],
    ["curl/8", "Passkey"],
  ])("names passkeys from the user agent: %s", (ua, name) => {
    expect(defaultPasskeyName(ua)).toBe(name);
  });
});
