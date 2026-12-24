import { describe, expect, it } from "vitest";

import { readAddress } from "./markdown-address";

const PAGE = "https://suite.example/annotation/annotation-workspace?task_id=T001";

const read = (address: string) => readAddress(address, PAGE);

describe("where an address in the guidelines leads", () => {
  it.each([
    ["/help", "https://suite.example/help"],
    ["pictures/a.png", "https://suite.example/annotation/pictures/a.png"],
    ["https://suite.example/help#top", "https://suite.example/help#top"],
    ["https:/help", "https://suite.example/help"],
    ["/a%20b?q=x%0Ay", "https://suite.example/a%20b?q=x%0Ay"],
  ])("%s is on the platform's own site", (address, href) => {
    expect(read(address)).toEqual({ kind: "ownSite", href });
  });

  it.each([
    ["https://other.example/a.png", "https://other.example/a.png"],
    ["http://suite.example/a", "http://suite.example/a"],
    ["//other.example/a", "https://other.example/a"],
    ["\\\\other.example\\a", "https://other.example/a"],
    ["HTTPS://Other.Example", "https://other.example/"],
    ["https://suite.example@other.example/", "https://suite.example@other.example/"],
    ["https://suite.example.other.example/", "https://suite.example.other.example/"],
    ["https://suite.example:8443/", "https://suite.example:8443/"],
  ])("%s is on another site", (address, href) => {
    expect(read(address)).toEqual({ kind: "otherSite", href });
  });

  it("knows a mail address and a heading of the same guidelines", () => {
    expect(read("mailto:lead@example.com")).toEqual({
      kind: "mail",
      href: "mailto:lead@example.com",
    });
    expect(read("#%E5%88%A4%E6%BA%96")).toEqual({ kind: "heading", anchor: "判準" });
    expect(read("#判準")).toEqual({ kind: "heading", anchor: "判準" });
    expect(read(" \n#a")).toEqual({ kind: "heading", anchor: "a" });
    expect(read("#%E5%88")).toEqual({ kind: "heading", anchor: "%E5%88" });
  });

  it.each([
    "javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    " javascript:alert(1)",
    "\u0001javascript:alert(1)",
    "java\nscript:alert(1)",
    "java\tscript:alert(1)",
    "%20%20java%0Ascript:alert(1)",
    "%01javascript:alert(1)",
    "data:text/html,x",
    "file:///etc/hosts",
    "vbscript:x",
    "blob:https://suite.example/6a4d",
    "ftp://suite.example/a",
    "tel:123",
    "https://",
    "",
    "  ",
  ])("refuses %j", (address) => {
    expect(read(address)).toEqual({ kind: "refused" });
  });
});
