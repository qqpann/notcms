import { afterEach, describe, expect, it, vi } from "vitest";
import { apiFetch, apiRoutes, apiUrl, getApiHost } from "../src/api";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("getApiHost", () => {
  it("defaults to the production API", () => {
    vi.stubEnv("NOTCMS_API_HOST", undefined);
    expect(getApiHost()).toBe("https://api.notcms.com/v1");
  });

  it("reads NOTCMS_API_HOST on each call", () => {
    vi.stubEnv("NOTCMS_API_HOST", "https://api.example.com/v1");
    expect(getApiHost()).toBe("https://api.example.com/v1");
    vi.stubEnv("NOTCMS_API_HOST", "http://127.0.0.1:8787/v1");
    expect(getApiHost()).toBe("http://127.0.0.1:8787/v1");
  });
});

describe("apiUrl", () => {
  it("appends encoded segments to the host path", () => {
    vi.stubEnv("NOTCMS_API_HOST", "https://api.example.com/v1/");
    expect(apiUrl("ws", "a/b?c#d").toString()).toBe(
      "https://api.example.com/v1/ws/a%2Fb%3Fc%23d"
    );
  });

  it("throws a TypeError when the host is not a URL", () => {
    vi.stubEnv("NOTCMS_API_HOST", "not a URL");
    expect(() => apiUrl("ws")).toThrow(TypeError);
  });
});

describe("apiRoutes", () => {
  it("builds the CLI schema URL with an encoded workspace ID", () => {
    vi.stubEnv("NOTCMS_API_HOST", "https://api.example.com/v1");
    expect(apiRoutes.schema("ws/1").toString()).toBe(
      "https://api.example.com/v1/ws/ws%2F1/schema?include=options%2Crelations"
    );
  });

  it("builds the device login URLs", () => {
    vi.stubEnv("NOTCMS_API_HOST", "https://api.example.com/v1");
    expect(apiRoutes.cliDeviceAuthorization().toString()).toBe(
      "https://api.example.com/v1/cli/device/authorization"
    );
    expect(apiRoutes.cliDeviceToken().toString()).toBe(
      "https://api.example.com/v1/cli/device/token"
    );
  });
});

describe("apiFetch", () => {
  it("sends the secret key as a bearer token", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}"));
    vi.stubGlobal("fetch", fetchMock);

    await apiFetch(new URL("https://api.example.com/v1/x"), {
      method: "GET",
      secretKey: "sk_test",
    });

    expect(fetchMock).toHaveBeenCalledWith("https://api.example.com/v1/x", {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer sk_test",
      },
      body: undefined,
      signal: undefined,
    });
  });

  it("omits the Authorization header without a secret key", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}"));
    vi.stubGlobal("fetch", fetchMock);

    await apiFetch("https://api.example.com/v1/x", {
      method: "POST",
      contentType: "application/x-www-form-urlencoded",
      body: "a=1",
    });

    expect(fetchMock.mock.calls[0][1].headers).toEqual({
      "Content-Type": "application/x-www-form-urlencoded",
    });
  });
});
