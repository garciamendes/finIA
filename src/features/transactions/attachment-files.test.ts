import { describe, expect, it } from "vitest";
import { safeFileName, sniffAttachmentType } from "./attachment-files";

const bytes = (...parts: Array<string | number[]>) =>
  new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)));

describe("attachment files", () => {
  it("detects allowed types by signature", () => {
    expect(sniffAttachmentType(bytes([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffAttachmentType(bytes("\x89PNG\r\n\x1a\n", [0]))).toBe("image/png");
    expect(sniffAttachmentType(bytes("RIFF", [0, 0, 0, 0], "WEBP"))).toBe("image/webp");
    expect(sniffAttachmentType(bytes("%PDF-1.7"))).toBe("application/pdf");
    expect(sniffAttachmentType(bytes([0, 0, 0, 24], "ftypheic"))).toBe("image/heic");
  });

  it("rejects everything else, whatever the extension says", () => {
    expect(sniffAttachmentType(bytes("<svg xmlns="))).toBeNull();
    expect(sniffAttachmentType(bytes("<html>"))).toBeNull();
    expect(sniffAttachmentType(bytes([0x4d, 0x5a]))).toBeNull();
    expect(sniffAttachmentType(new Uint8Array())).toBeNull();
  });

  it("sanitizes display names", () => {
    expect(safeFileName("../../etc/passwd", "image/jpeg")).toBe("passwd.jpg");
    expect(safeFileName("nota fiscal.PDF", "application/pdf")).toBe("nota fiscal.PDF");
    expect(safeFileName('a"<b>.png', "image/png")).toBe("ab.png");
    expect(safeFileName("", "image/png")).toBe("receipt.png");
  });
});
