import { isProblem } from "@kanzo-tech/shared";
import { describe, expect, it } from "vitest";
import { type Credential, cloudOf, directorySas, gcsBoundary, principalOf, s3Policy, scope, vend } from "./vend.ts";

const aws: Credential = { aws: { roleArn: "arn:aws:iam::1:role/r", region: "us-east-1" } };
const azure: Credential = { azure: { tenantId: "t", clientId: "c" } };
const gcp: Credential = { gcp: { serviceAccount: "sa@p.iam.gserviceaccount.com" } };
const refused = expect.objectContaining({ code: "storage/path" });

describe("cloudOf", () => {
  it("names the one cloud a credential is an identity in, with that cloud's fields", () => {
    expect([cloudOf(aws), cloudOf(azure), cloudOf(gcp)]).toEqual(["aws", "azure", "gcp"]);
    for (const bad of [undefined, null, {}, { aws: {} }, { gcp: { serviceAccount: "" } }, { ...aws, ...gcp }, { azure: { tenantId: "t" } }]) {
      expect(() => cloudOf(bad), JSON.stringify(bad)).toThrow(expect.objectContaining({ code: "storage/credential" }));
    }
  });
});

describe("scope", () => {
  it("opens the prefix a URL names, in the credential's cloud", () => {
    expect(scope(aws, "s3://b/graphs/g1/")).toEqual({ bucket: "b", prefix: "graphs/g1" });
    expect(scope(aws, "s3a://b/graphs/sales/q3")).toEqual({ bucket: "b", prefix: "graphs/sales/q3" });
    expect(scope(azure, "abfss://c@ACCT.dfs.core.windows.net/x/y")).toEqual({ bucket: "c", account: "acct", prefix: "x/y" });
    expect(scope(gcp, "gs://g/raw/2026")).toEqual({ bucket: "g", prefix: "raw/2026" });
  });

  it("refuses a URL in another cloud, a whole bucket, and a path that climbs", () => {
    for (const [credential, url] of [
      [aws, "gs://b/graphs/g1"], [gcp, "s3://b/graphs/g1"], [azure, "s3://b/x"], [aws, "abfss://c@acct.dfs.core.windows.net/x"],
      [aws, "s3://b/"], [aws, "s3://b"], [azure, "abfss://c@acct.dfs.core.windows.net/"], [azure, "abfss://c@other.example.org/x"],
      [aws, "s3://b/graphs/../x"], [aws, "s3://b/graphs/./g1"], [aws, "s3://b/graphs//g1"], [aws, "https://b/graphs/g1"], [aws, "graphs/g1"],
    ] as const) {
      expect(() => scope(credential, url), url).toThrow(refused);
    }
  });
});

describe("principalOf", () => {
  it("names the role a trust policy trusts for an assumed-role session, and any other principal as it is", () => {
    expect(principalOf("arn:aws:sts::123:assumed-role/keasy-storage/i-0abc")).toBe("arn:aws:iam::123:role/keasy-storage");
    expect(principalOf("arn:aws-us-gov:sts::123:assumed-role/r/s")).toBe("arn:aws-us-gov:iam::123:role/r");
    expect(principalOf("arn:aws:iam::123:user/ci")).toBe("arn:aws:iam::123:user/ci");
  });
});

describe("s3Policy", () => {
  it("reads and lists the prefix, or writes under it; never deletes, and writing does not read", () => {
    const read = JSON.parse(s3Policy("b", "graphs/g1", "read"));
    expect(read.Statement[0]).toEqual({ Effect: "Allow", Action: ["s3:GetObject"], Resource: ["arn:aws:s3:::b/graphs/g1/*"] });
    expect(read.Statement[1].Condition.StringLike["s3:prefix"]).toEqual(["graphs/g1/*"]);
    const write = JSON.parse(s3Policy("b", "graphs/g1", "write"));
    expect(write.Statement).toEqual([
      { Effect: "Allow", Action: ["s3:PutObject", "s3:AbortMultipartUpload"], Resource: ["arn:aws:s3:::b/graphs/g1/*"] },
    ]);
  });
});

describe("directorySas", () => {
  // A directory SAS of one fixed delegation key and window. The signatures are the ones Keasy's
  // hand-written signer (keasy server, storage_client/vend.rs) produced for the same inputs on
  // 4 November 2026: two implementations agreeing on Azure's string-to-sign.
  const key = {
    signedObjectId: "23657296-5cd5-45b0-a809-d972a7f4dfe1",
    signedTenantId: "ab1f708d-50f6-404c-a006-d71b2ac7a606",
    signedStartsOn: new Date("2026-11-04T17:00:00Z"),
    signedExpiresOn: new Date("2026-11-04T19:00:00Z"),
    signedService: "b",
    signedVersion: "2022-11-02",
    value: "a2V5LWZvci10aGUtdmVjdG9yLXRlc3QtMzItYnl0ZXMhIQ==",
  };
  const sas = (access: "read" | "write") =>
    new URLSearchParams(
      directorySas("devstoreaccount1", "org-a", "graphs/g5", access, key, new Date("2026-11-04T17:00:00Z"), new Date("2026-11-04T18:00:00Z"), "2022-11-02"),
    );

  it("names the directory and its depth, and signs as Azure's string-to-sign says", () => {
    const read = sas("read");
    expect([read.get("sr"), read.get("sdd"), read.get("sp"), read.get("spr")]).toEqual(["d", "2", "rl", "https"]);
    expect(read.get("sig")).toBe("PQA11Sf87khssSmiN5ANXFrvU386X2doyzGiwYxLwYw=");
    const write = sas("write");
    expect(write.get("sp")).toBe("cw");
    expect(write.get("sig")).toBe("El/VrfMn81NLk7S0pjcpYFhf7WRgB2ZECLfB+mv/v5w=");
  });
});

describe("gcsBoundary", () => {
  it("bounds a token to the prefix's objects, and to listing under it only to read", () => {
    const read = gcsBoundary("b", "graphs/g1", "read").accessBoundary.accessBoundaryRules[0]!;
    expect(read.availablePermissions).toEqual(["inRole:roles/storage.objectViewer"]);
    expect(read.availabilityCondition.expression).toContain("startsWith('projects/_/buckets/b/objects/graphs/g1/')");
    expect(read.availabilityCondition.expression).toContain("objectListPrefix");
    const write = gcsBoundary("b", "graphs/g1", "write").accessBoundary.accessBoundaryRules[0]!;
    expect(write.availablePermissions).toEqual(["inRole:roles/storage.objectCreator"]);
    expect(write.availabilityCondition.expression).not.toContain("objectListPrefix");
  });
});

describe("vend", () => {
  it("refuses a URL outside the credential's cloud before it asks any cloud", async () => {
    await expect(vend(aws, "gs://b/elsewhere", "read", "s")).rejects.toSatisfy((e: unknown) => isProblem(e) && (e as { code: string }).code === "storage/path");
  });
});
