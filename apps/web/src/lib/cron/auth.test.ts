import { describe, expect, it } from "vitest";

import { isAuthorizedCronRequest } from "./auth";

const request = (authorization?: string) =>
  new Request("http://localhost/api/cron/noop", {
    headers: authorization ? { authorization } : {},
  });

describe("isAuthorizedCronRequest", () => {
  it("accepts the exact bearer secret", () => {
    expect(isAuthorizedCronRequest(request("Bearer s3cret"), "s3cret")).toBe(true);
  });

  it.each([undefined, "Bearer wrong", "s3cret", "Bearer s3cret2", "bearer s3cret"])(
    "rejects authorization %j",
    (header) => {
      expect(isAuthorizedCronRequest(request(header), "s3cret")).toBe(false);
    },
  );

  it.each([undefined, ""])("refuses everything when the secret is %j", (secret) => {
    expect(isAuthorizedCronRequest(request("Bearer "), secret)).toBe(false);
    expect(isAuthorizedCronRequest(request("Bearer undefined"), secret)).toBe(false);
  });
});
