import { fc, test } from "@fast-check/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseRetryAfter, retryDelayMs } from "@/shared/lib/outbound/retry";

const NOW = new Date("2026-12-19T10:00:05.000Z");

describe("parseRetryAfter", () => {
  it.each([
    ["120", 120],
    ["0", 0],
    ["604800", 604_800],
    ["Sat, 19 Dec 2026 10:02:05 GMT", 120],
  ])("reads %j as %i seconds", (value, seconds) => {
    expect(parseRetryAfter(value, NOW)).toBe(seconds);
  });

  it.each([
    undefined,
    "",
    " ",
    "1.5",
    "soon",
    "-5",
    "1e3",
    "0x10",
    "Infinity",
    "xSat, 19 Dec 2026 10:02:05 GMT",
    "Sat, 19 Dec 2026 10:02:05 GMT, 7",
  ])("does not read %j", (value) => {
    expect(parseRetryAfter(value, NOW)).toBeUndefined();
  });

  it.each(["Sat, 19 Dec 2026 10:00:05 GMT", "Sat, 19 Dec 2026 09:00:00 GMT"])(
    "adds no delay for %s, which is not in the future",
    (value) => {
      expect(
        retryDelayMs({
          attempt: 1,
          random: () => 0.5,
          retryAfterSeconds: parseRetryAfter(value, NOW),
        }),
      ).toBe(5000);
    },
  );

  it("reads a date in the past as 0 seconds", () => {
    expect(parseRetryAfter("Sat, 19 Dec 2026 09:00:00 GMT", NOW)).toBe(0);
  });

  it("rounds the time between two seconds up", () => {
    expect(
      parseRetryAfter(
        "Sat, 19 Dec 2026 10:02:05 GMT",
        new Date("2026-12-19T10:00:05.400Z"),
      ),
    ).toBe(120);
  });

  describe("in the date formats of RFC 9110", () => {
    const NOON = new Date("2026-12-22T12:00:00.000Z");

    afterEach(() => {
      vi.unstubAllEnvs();
    });

    describe.each(["UTC", "America/New_York", "Asia/Tokyo"])(
      "on a server in %s",
      (timezone) => {
        it.each([
          ["IMF-fixdate", "Tue, 22 Dec 2026 12:01:00 GMT"],
          ["RFC 850", "Tuesday, 22-Dec-26 12:01:00 GMT"],
          ["asctime", "Tue Dec 22 12:01:00 2026"],
        ])("reads a minute from now as 60 seconds: %s", (_format, value) => {
          vi.stubEnv("TZ", timezone);

          expect(parseRetryAfter(value, NOON)).toBe(60);
        });
      },
    );

    it("reads an asctime day of one digit, which is padded with a space", () => {
      expect(
        parseRetryAfter(
          "Sun Dec  6 12:01:00 2026",
          new Date("2026-12-06T12:00:00.000Z"),
        ),
      ).toBe(60);
    });

    it.each(["Tuesday, 22-Dec-26 11:00:00 GMT", "Tue Dec 22 11:00:00 2026"])(
      "adds no delay for %s, which has passed",
      (value) => {
        expect(
          retryDelayMs({
            attempt: 1,
            random: () => 0.5,
            retryAfterSeconds: parseRetryAfter(value, NOON),
          }),
        ).toBe(5000);
      },
    );

    it.each([
      "1.5",
      "tomorrow",
      "",
      "xTuesday, 22-Dec-26 12:01:00 GMT",
      "Tuesday, 22-Dec-26 12:01:00 GMT, 7",
      "Tuesday, 22-Dec-26 12:01:00",
      "xTue Dec 22 12:01:00 2026",
      "Tue Dec 22 12:01:00 2026, 7",
      "2026-12-22T12:01:00Z",
      "Dec 22 2026",
    ])("does not read %j", (value) => {
      expect(parseRetryAfter(value, NOON)).toBeUndefined();
    });
  });

  describe("on a day that the month may not have", () => {
    it.each([
      ["IMF-fixdate", "Sat, 31 Feb 2026 10:00:00 GMT"],
      ["IMF-fixdate", "Fri, 31 Apr 2026 10:00:00 GMT"],
      ["RFC 850", "Saturday, 31-Feb-26 10:00:00 GMT"],
      ["RFC 850", "Friday, 31-Apr-26 10:00:00 GMT"],
      ["asctime", "Sat Feb 31 10:00:00 2026"],
      ["asctime", "Fri Apr 31 10:00:00 2026"],
    ])("does not read a day that does not exist: %s, %s", (_format, value) => {
      expect(
        parseRetryAfter(value, new Date("2026-02-28T10:00:00.000Z")),
      ).toBeUndefined();
    });

    it.each([
      ["IMF-fixdate", "Tue, 29 Feb 2028 10:00:00 GMT"],
      ["RFC 850", "Tuesday, 29-Feb-28 10:00:00 GMT"],
      ["asctime", "Tue Feb 29 10:00:00 2028"],
    ])("reads 29 February in a leap year: %s", (_format, value) => {
      expect(parseRetryAfter(value, new Date("2028-02-29T09:59:00.000Z"))).toBe(
        60,
      );
    });

    it.each([
      ["IMF-fixdate", "Sun, 29 Feb 2026 10:00:00 GMT"],
      ["RFC 850", "Sunday, 29-Feb-26 10:00:00 GMT"],
      ["asctime", "Sun Feb 29 10:00:00 2026"],
    ])("does not read 29 February in another year: %s", (_format, value) => {
      expect(
        parseRetryAfter(value, new Date("2026-02-28T10:00:00.000Z")),
      ).toBeUndefined();
    });
  });

  test.prop([fc.string()])(
    "returns whole seconds or nothing for any header",
    (value) => {
      const seconds = parseRetryAfter(value, NOW);

      expect(seconds === undefined || Number.isInteger(seconds)).toBe(true);
    },
  );
});
