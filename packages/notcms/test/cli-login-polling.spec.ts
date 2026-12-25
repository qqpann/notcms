import { loginViaBrowser } from "../src/cli/features/login";

vi.mock("node:child_process", () => ({
  spawn: () => ({ on: vi.fn(), unref: vi.fn() }),
}));

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

const deviceAuthorization = {
  device_code: "device-code-with-enough-entropy-1234567890",
  user_code: "ABCD-EFGH",
  verification_uri: "https://dash.example.com/cli/login",
  verification_uri_complete:
    "https://dash.example.com/cli/login?user_code=ABCD-EFGH",
  expires_in: 600,
  interval: 2,
};
const pending = () => json({ error: "authorization_pending" }, 400);
const approved = () =>
  json({ secret_key: "ncsec_ok", workspace_id: "ws_ok" }, 200);
const credentials = { secretKey: "ncsec_ok", workspaceId: "ws_ok" };

describe("loginViaBrowser polling", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  /** Seconds from the start of the login at which each poll was sent. */
  let pollTimes: number[];

  function startLogin(
    authorization: Record<string, unknown>,
    polls: Array<() => Response | Promise<Response>>
  ) {
    const startedAt = Date.now();
    fetchMock.mockImplementation(async (url: string) => {
      if (url.endsWith("/authorization")) return json(authorization);
      pollTimes.push((Date.now() - startedAt) / 1000);
      const respond = polls[Math.min(pollTimes.length, polls.length) - 1];
      return respond();
    });
    const result = loginViaBrowser();
    // Keep a rejection that settles while the clock advances from being
    // reported as unhandled. Each test still asserts on the returned promise.
    result.catch(() => {});
    return result;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv("NOTCMS_API_HOST", "https://api.example.com/v1");
    vi.spyOn(console, "log").mockImplementation(() => {});
    pollTimes = [];
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("waits five more seconds after the API asks to slow down", async () => {
    const login = startLogin(deviceAuthorization, [
      pending,
      () => json({ error: "slow_down" }, 429),
      pending,
      approved,
    ]);
    await vi.advanceTimersByTimeAsync(60_000);

    await expect(login).resolves.toEqual(credentials);
    expect(pollTimes).toEqual([2, 4, 11, 18]);
  });

  it.each([
    ["a lost connection", () => Promise.reject(new TypeError("fetch failed"))],
    ["a 503 with a JSON body", () => json({ error: "unavailable" }, 503)],
    ["a non-JSON response", () => new Response("<html>", { status: 502 })],
    ["a non-JSON success", () => new Response("<html>", { status: 200 })],
  ])("keeps polling after %s, half as often", async (_name, fail) => {
    const login = startLogin(deviceAuthorization, [fail, fail, approved]);
    await vi.advanceTimersByTimeAsync(60_000);

    await expect(login).resolves.toEqual(credentials);
    expect(pollTimes).toEqual([2, 6, 14]);
  });

  it.each([
    ["polls every five seconds when the API sends no interval", undefined, 5],
    ["polls at least every 30 seconds", 120, 30],
    ["polls at most once a second", 0.1, 1],
  ])("%s", async (_name, interval, expected) => {
    const login = startLogin({ ...deviceAuthorization, interval }, [approved]);
    await vi.advanceTimersByTimeAsync(60_000);

    await expect(login).resolves.toEqual(credentials);
    expect(pollTimes).toEqual([expected]);
  });

  it.each([
    ["access_denied", "Login was denied."],
    ["expired_token", "Login timed out. Run the command again to retry."],
    [
      "invalid_request",
      "Browser login failed. Run the command again to retry.",
    ],
  ])("stops polling on %s", async (error, message) => {
    const login = startLogin(deviceAuthorization, [() => json({ error }, 400)]);
    await vi.advanceTimersByTimeAsync(60_000);

    await expect(login).rejects.toThrow(message);
    expect(pollTimes).toEqual([2]);
  });

  it("does not accept a successful response without credentials", async () => {
    const login = startLogin(deviceAuthorization, [
      () => json({ secret_key: "ncsec_ok" }),
    ]);
    await vi.advanceTimersByTimeAsync(60_000);

    await expect(login).rejects.toThrow("Browser login failed.");
  });

  it("gives up when the device code expires", async () => {
    const login = startLogin({ ...deviceAuthorization, expires_in: 5 }, [
      pending,
    ]);
    await vi.advanceTimersByTimeAsync(60_000);

    await expect(login).rejects.toThrow("Login timed out.");
    expect(pollTimes).toEqual([2, 4, 6]);
  });

  it.each([
    ["is rate limited", () => json({ error: "rate_limited" }, 429)],
    ["returns HTML", () => new Response("<html>")],
    [
      "omits the user code",
      () => json({ ...deviceAuthorization, user_code: undefined }),
    ],
    [
      "returns an error status with a complete body",
      () => json(deviceAuthorization, 500),
    ],
  ])("fails to start when the API %s", async (_name, respond) => {
    fetchMock.mockImplementation(async () => respond());

    await expect(loginViaBrowser()).rejects.toThrow(
      "Failed to start browser login. Please try again."
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
