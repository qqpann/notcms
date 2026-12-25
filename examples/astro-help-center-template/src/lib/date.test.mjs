import assert from "node:assert/strict";
import { test } from "node:test";
import { formatDate, hasArrived, toStartDate } from "./date.ts";

test("shows a date without a time as the same day in every time zone", () => {
  for (const timeZone of ["America/Los_Angeles", "Asia/Tokyo"]) {
    assert.equal(
      formatDate("2026-12-01", { locale: "en-US", timeZone }),
      "December 1, 2026"
    );
  }
  assert.equal(
    formatDate("2026-12-01T20:00:00Z", {
      locale: "ja-JP",
      timeZone: "Asia/Tokyo",
    }),
    "2026年12月2日"
  );
});

test("publishes a scheduled date when the day starts in the site's time zone", () => {
  const now = new Date("2026-11-30T16:00:00Z");
  assert.equal(hasArrived("2026-12-01", "Asia/Tokyo", now), true);
  assert.equal(hasArrived("2026-12-01", "Europe/London", now), false);
  assert.equal(hasArrived("2026-11-30T15:59:00Z", "Asia/Tokyo", now), true);
  assert.equal(hasArrived("2026-11-30T16:01:00Z", "Asia/Tokyo", now), false);
});

test("uses the start of a date range", () => {
  assert.equal(toStartDate("2026-12-01 - 2026-12-03"), "2026-12-01");
  assert.equal(
    toStartDate(
      "2026-12-01T10:00:00.000+09:00 - 2026-12-01T12:00:00.000+09:00"
    ),
    "2026-12-01T10:00:00.000+09:00"
  );
  assert.equal(toStartDate("2026-12-01"), "2026-12-01");
  assert.equal(toStartDate(null), null);
});
