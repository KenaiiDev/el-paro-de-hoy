import { describe, expect, it } from "vitest";
import robots from "../robots";
import sitemap from "../sitemap";

describe("robots", () => {
  it("lets crawlers read the page but not the API, and points to the sitemap", () => {
    expect(robots()).toEqual({
      rules: { userAgent: "*", allow: "/", disallow: "/api/" },
      sitemap: "https://hayparo.com.ar/sitemap.xml",
    });
  });
});

describe("sitemap", () => {
  it("lists the home page", () => {
    expect(sitemap()).toEqual([{ url: "https://hayparo.com.ar/", changeFrequency: "hourly" }]);
  });
});
