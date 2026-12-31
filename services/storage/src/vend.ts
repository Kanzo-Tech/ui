/**
 * A credential that opens one prefix of a workspace's storage — for reading and listing, or for
 * writing — for an hour, in Iceberg REST's `StorageCredential` form: what `@fossil-lang/storage`
 * consumes in the browser. The temporary credentials of Unity Catalog and Polaris, narrowed.
 *
 * Unity Catalog's model, its names kept: a **storage credential** is a cloud identity the workspace
 * created for the deployment to act as — an IAM role, an Azure app registration, a Google service
 * account — and names no path; an **external location** is a path and the credential that reaches
 * it. Both are the application's data, per workspace, and the application's server sends the
 * credential with each ask, after deciding the person may open the path. This service keeps neither:
 * a deployment-wide list of locations was one deployment per organization in disguise.
 *
 * Nothing here signs or mints. Each cloud's own SDK does: STS's AssumeRole with a session policy
 * (AWS), a user delegation SAS over a directory (Azure), a Credential Access Boundary over an
 * impersonated service account (Google). This module chooses the scope and names the keys. Its
 * authority is the deployment's identity — the AWS default chain, `DefaultAzureCredential`, Google's
 * ADC — which the workspace's credential trusts; no secret of the workspace's is stored or sent.
 *
 * What would reverse it: a workspace that cannot federate and hands over a static key. Then the
 * credential carries a secret, sealed with the workspace's key in OpenBao, and is opened here.
 */
import { AssumeRoleCommand, GetCallerIdentityCommand, STSClient } from "@aws-sdk/client-sts";
import { ClientAssertionCredential, DefaultAzureCredential, type TokenCredential } from "@azure/identity";
import { DataLakeServiceClient, DirectorySASPermissions, generateDataLakeSASQueryParameters, SASProtocol } from "@azure/storage-file-datalake";
import { Problem } from "@kanzo-tech/shared";
import { DownscopedClient, GoogleAuth, Impersonated } from "google-auth-library";
import { decodeJwt } from "jose";

export type Access = "read" | "write";

/** Iceberg REST's `StorageCredential`, verbatim: a prefix, and the configuration that opens it. */
export interface StorageCredential {
  readonly prefix: string;
  readonly config: Readonly<Record<string, string>>;
}

/**
 * Unity Catalog's storage credential: one cloud identity the deployment acts as, trusted by the
 * workspace, with no path and no key. Exactly one cloud is named.
 */
export type Credential =
  | {
      readonly aws: {
        /** The workspace's role, whose trust policy names the deployment's principal and `externalId`. */
        readonly roleArn: string;
        /** The confused-deputy guard: the application generates one per credential. */
        readonly externalId?: string;
        /** The buckets' region, written into the credential for the reader. */
        readonly region: string;
        /** An S3-compatible store's STS endpoint (MinIO, SeaweedFS); AWS's own when absent. */
        readonly stsEndpoint?: string;
        /** An S3-compatible store's S3 endpoint, as the reader reaches it. */
        readonly s3Endpoint?: string;
      };
    }
  | {
      /** An app registration in the workspace's tenant, with a federated credential that trusts the deployment's identity. */
      readonly azure: { readonly tenantId: string; readonly clientId: string };
    }
  | {
      /** A service account the deployment's identity may impersonate (`roles/iam.serviceAccountTokenCreator`). */
      readonly gcp: { readonly serviceAccount: string };
    };

export type Cloud = "aws" | "azure" | "gcp";

/** The one cloud a credential names, or `storage/credential` when it names none or several. */
export function cloudOf(credential: unknown): Cloud {
  const named = (["aws", "azure", "gcp"] as const).filter((c) => credential !== null && typeof credential === "object" && c in credential);
  if (named.length !== 1) throw new Problem("storage/credential", "a credential names exactly one of aws, azure, gcp");
  const c = credential as Record<Cloud, Record<string, unknown>>;
  const fields: Record<Cloud, readonly string[]> = { aws: ["roleArn", "region"], azure: ["tenantId", "clientId"], gcp: ["serviceAccount"] };
  const missing = fields[named[0]!].filter((f) => typeof c[named[0]!]?.[f] !== "string" || c[named[0]!][f] === "");
  if (missing.length > 0) throw new Problem("storage/credential", `a ${named[0]} credential names ${missing.join(", ")}`);
  return named[0]!;
}

/** Unity Catalog's and Polaris's lifetime. Readers renew before it lapses. */
export const LIFETIME_S = 3600;

/** Azure refuses a SAS whose start is ahead of its clock; Polaris backdates by the same margin. */
const SKEW_MS = 5 * 60 * 1000;

/** A storage URL taken apart: the cloud it is in, the bucket (or the account's container) and the path's segments. */
interface Parsed {
  readonly cloud: Cloud;
  readonly bucket: string;
  readonly account?: string;
  readonly segments: readonly string[];
}

const SCHEMES: Readonly<Record<string, Cloud>> = { s3: "aws", s3a: "aws", abfss: "azure", gs: "gcp" };

/**
 * `s3://b/a`, `abfss://c@account.dfs.core.windows.net/a`, `gs://b/a`. The path is taken as the text
 * names it: a `.`, a `..` or an empty segment is refused, never resolved, so what the application
 * checked against its external location and what is signed are the same string.
 */
export function parse(url: string): Parsed {
  const refuse = (why: string) => new Problem("storage/path", `${url}: ${why}`, { path: url });
  const match = /^([a-z0-9]+):\/\/([^/]+)(\/.*)?$/i.exec(url);
  const cloud = match && SCHEMES[match[1]!.toLowerCase()];
  if (!match || !cloud) throw refuse("not an s3://, abfss:// or gs:// URL");
  const path = (match[3] ?? "").replace(/^\/|\/$/g, "");
  const segments = path === "" ? [] : path.split("/");
  if (segments.some((s) => s === "" || s === "." || s === "..")) throw refuse("a path names no `.`, `..` or empty segment");
  if (cloud === "azure") {
    const at = /^([^@]+)@([a-z0-9]+)\.dfs\.core\.windows\.net$/i.exec(match[2]!);
    if (!at) throw refuse("names no container@account.dfs.core.windows.net");
    return { cloud, bucket: at[1]!, account: at[2]!.toLowerCase(), segments };
  }
  if (/[@:]/.test(match[2]!)) throw refuse("names no bucket");
  return { cloud, bucket: match[2]!, segments };
}

/**
 * The prefix `url` names, in the cloud `credential` is an identity of. Whether the path lies in one
 * of the workspace's external locations, and whether this person may open it, is the application's
 * decision, taken before it asks: this service checks only what it signs — a path that climbs, a
 * whole bucket, a URL in another cloud than the credential's.
 */
export function scope(credential: Credential, url: string): { bucket: string; account?: string; prefix: string } {
  const wanted = parse(url);
  const cloud = cloudOf(credential);
  if (wanted.cloud !== cloud) throw new Problem("storage/path", `${url} is not in ${cloud}, the credential's cloud`, { path: url });
  if (wanted.segments.length === 0) throw new Problem("storage/path", `${url} names a whole bucket`, { path: url });
  return { bucket: wanted.bucket, ...(wanted.account ? { account: wanted.account } : {}), prefix: wanted.segments.join("/") };
}

/** Read and list the prefix, or write under it. Never delete, and writing does not read. */
export function s3Policy(bucket: string, prefix: string, access: Access): string {
  const objects = `arn:aws:s3:::${bucket}/${prefix}/*`;
  const Statement =
    access === "read"
      ? [
          { Effect: "Allow", Action: ["s3:GetObject"], Resource: [objects] },
          {
            Effect: "Allow",
            Action: ["s3:ListBucket"],
            Resource: [`arn:aws:s3:::${bucket}`],
            Condition: { StringLike: { "s3:prefix": [`${prefix}/*`] } },
          },
        ]
      : [{ Effect: "Allow", Action: ["s3:PutObject", "s3:AbortMultipartUpload"], Resource: [objects] }];
  return JSON.stringify({ Version: "2012-10-17", Statement });
}

/** The directory SAS's permissions: read and list, or create and write. */
export function sasPermissions(access: Access): DirectorySASPermissions {
  return DirectorySASPermissions.parse(access === "read" ? "rl" : "cw");
}

/** The SDK's directory SAS, for a delegation key already obtained. */
export function directorySas(
  account: string,
  container: string,
  prefix: string,
  access: Access,
  key: Parameters<typeof generateDataLakeSASQueryParameters>[1],
  startsOn: Date,
  expiresOn: Date,
  version?: string,
): string {
  return generateDataLakeSASQueryParameters(
    {
      fileSystemName: container,
      pathName: prefix,
      isDirectory: true,
      protocol: SASProtocol.Https,
      permissions: sasPermissions(access),
      startsOn,
      expiresOn,
      ...(version ? { version } : {}),
    },
    key,
    account,
  ).toString();
}

type Aws = Extract<Credential, { aws: unknown }>["aws"];
type Azure = Extract<Credential, { azure: unknown }>["azure"];
type Gcp = Extract<Credential, { gcp: unknown }>["gcp"];

/** The workspace's role, assumed as the deployment's identity; `Policy` narrows it to one prefix. */
async function assume(c: Aws, session: string, policy?: string) {
  const sts = new STSClient({ region: c.region, ...(c.stsEndpoint ? { endpoint: c.stsEndpoint } : {}) });
  const { Credentials: k } = await sts.send(
    new AssumeRoleCommand({
      RoleArn: c.roleArn,
      ExternalId: c.externalId,
      RoleSessionName: session,
      ...(policy ? { Policy: policy } : {}),
      DurationSeconds: LIFETIME_S,
    }),
  );
  if (!k?.AccessKeyId || !k.SecretAccessKey || !k.SessionToken || !k.Expiration) {
    throw new Problem("storage/refused", "STS answered without a credential");
  }
  return { AccessKeyId: k.AccessKeyId, SecretAccessKey: k.SecretAccessKey, SessionToken: k.SessionToken, Expiration: k.Expiration };
}

async function s3(c: Aws, bucket: string, prefix: string, access: Access, session: string): Promise<StorageCredential> {
  const k = await assume(c, session, s3Policy(bucket, prefix, access));
  return {
    prefix: `s3://${bucket}/${prefix}/`,
    config: {
      "s3.access-key-id": k.AccessKeyId,
      "s3.secret-access-key": k.SecretAccessKey,
      "s3.session-token": k.SessionToken,
      "s3.session-token-expires-at-ms": String(k.Expiration.getTime()),
      "client.region": c.region,
      ...(c.s3Endpoint ? { "s3.endpoint": c.s3Endpoint, "s3.path-style-access": "true" } : {}),
    },
  };
}

/** The audience Entra gives a token one app presents to another as a federated credential. */
const AZURE_EXCHANGE = "api://AzureADTokenExchange";

/**
 * The workspace's app registration, signed into with the deployment's own Entra token as its
 * client assertion: Microsoft's "managed identity as a federated identity credential", which needs
 * no secret on either side and crosses tenants.
 */
function azureApp(c: Azure): TokenCredential {
  return new ClientAssertionCredential(c.tenantId, c.clientId, exchangeToken);
}

/** The deployment's Entra token for `AZURE_EXCHANGE`: what a workspace's app registration trusts. */
async function exchangeToken(): Promise<string> {
  const token = await deployment().getToken(`${AZURE_EXCHANGE}/.default`);
  if (!token) throw new Problem("storage/refused", "the deployment has no Azure identity");
  return token.token;
}

async function adls(account: string, container: string, prefix: string, access: Access, identity: TokenCredential): Promise<StorageCredential> {
  const host = `${account}.dfs.core.windows.net`;
  const startsOn = new Date(Date.now() - SKEW_MS);
  const expiresOn = new Date(Date.now() + LIFETIME_S * 1000);
  const key = await new DataLakeServiceClient(`https://${host}`, identity).getUserDelegationKey(startsOn, expiresOn);
  return {
    prefix: `abfss://${container}@${host}/${prefix}/`,
    config: {
      [`adls.sas-token.${host}`]: directorySas(account, container, prefix, access, key, startsOn, expiresOn),
      [`adls.sas-token-expires-at-ms.${host}`]: String(expiresOn.getTime()),
    },
  };
}

/** The Credential Access Boundary of a prefix: its objects, and (to read) listing under it. */
export function gcsBoundary(bucket: string, prefix: string, access: Access) {
  const resource = `projects/_/buckets/${bucket}`;
  const objects = `resource.name.startsWith('${resource}/objects/${prefix}/')`;
  const listing = `api.getAttribute('storage.googleapis.com/objectListPrefix', '').startsWith('${prefix}/')`;
  return {
    accessBoundary: {
      accessBoundaryRules: [
        {
          availableResource: `//storage.googleapis.com/${resource}`,
          availablePermissions: [access === "read" ? "inRole:roles/storage.objectViewer" : "inRole:roles/storage.objectCreator"],
          availabilityCondition: { expression: access === "read" ? `${objects} || ${listing}` : objects },
        },
      ],
    },
  };
}

/** The workspace's service account, impersonated by the deployment's ADC for at most an hour. */
async function impersonate(c: Gcp): Promise<Impersonated> {
  const source = await new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/cloud-platform"] }).getClient();
  return new Impersonated({
    sourceClient: source as never,
    targetPrincipal: c.serviceAccount,
    targetScopes: ["https://www.googleapis.com/auth/cloud-platform"],
    lifetime: LIFETIME_S,
  });
}

async function gcs(c: Gcp, bucket: string, prefix: string, access: Access): Promise<StorageCredential> {
  const downscoped = new DownscopedClient({ authClient: (await impersonate(c)) as never, credentialAccessBoundary: gcsBoundary(bucket, prefix, access) });
  const { token, res } = await downscoped.getAccessToken();
  if (!token) throw new Problem("storage/refused", "Google's STS answered without a token");
  const expiresIn = (res?.data as { expires_in?: number } | undefined)?.expires_in ?? LIFETIME_S;
  return {
    prefix: `gs://${bucket}/${prefix}/`,
    config: { "gcs.oauth2.token": token, "gcs.oauth2.token-expires-at": String(Date.now() + expiresIn * 1000) },
  };
}

/** The deployment's Azure identity, once: the SDK keeps and renews its own token. */
let azure: TokenCredential | undefined;
const deployment = () => (azure ??= new DefaultAzureCredential());

/** A cloud's refusal, as this service's: a `Problem` passes, anything else is `storage/refused`. */
async function refused<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof Problem) throw error;
    throw new Problem("storage/refused", `the store refused: ${(error as Error).message}`, {}, { cause: error });
  }
}

/**
 * One credential for the prefix `url` names, opened as the workspace's `credential`. `session` names
 * the person in the cloud's audit log (CloudTrail's `RoleSessionName`); the decision that they may
 * is the caller's, taken before it asks.
 */
export async function vend(credential: Credential, url: string, access: Access, session: string): Promise<StorageCredential> {
  const { bucket, account, prefix } = scope(credential, url);
  return refused(async () => {
    if ("aws" in credential) return s3(credential.aws, bucket, prefix, access, session);
    if ("azure" in credential) return adls(account!, bucket, prefix, access, azureApp(credential.azure));
    return gcs(credential.gcp, bucket, prefix, access);
  });
}

/**
 * Whether the deployment can act as `credential` at all — Unity Catalog's *Validate*, before any
 * path: the role assumed, the app signed into, the service account impersonated. Reading and writing
 * a path is the application's test of an external location, with a credential vended for it.
 */
export async function validate(credential: Credential, session: string): Promise<void> {
  cloudOf(credential);
  await refused(async () => {
    if ("aws" in credential) await assume(credential.aws, session);
    else if ("azure" in credential) await azureApp(credential.azure).getToken("https://storage.azure.com/.default");
    else await (await impersonate(credential.gcp)).getAccessToken();
  });
}

/** What a workspace's cloud is told to trust: the deployment's identity in each cloud it has one in. */
export interface Identity {
  readonly aws?: { readonly principalArn: string };
  readonly azure?: { readonly issuer: string; readonly subject: string; readonly audience: string };
  readonly gcp?: { readonly serviceAccount: string };
}

/**
 * The role a trust policy names for an assumed-role session: STS answers `GetCallerIdentity` with the
 * session (`arn:aws:sts::1:assumed-role/name/session`), and a trust policy wants the role. A role with
 * a path loses it here — STS does not say it — which is why the screen shows the ARN to copy, not to
 * trust blindly.
 */
export function principalOf(arn: string): string {
  const session = /^arn:(aws[\w-]*):sts::(\d+):assumed-role\/([^/]+)\/.+$/.exec(arn);
  return session ? `arn:${session[1]}:iam::${session[2]}:role/${session[3]}` : arn;
}

/** The deployment's identity, asked of each cloud's SDK; a cloud it has none in is left out. */
export async function identity(): Promise<Identity> {
  const settle = async <T>(run: () => Promise<T>) => run().then((v) => v, () => undefined);
  const [aws, azureId, gcp] = await Promise.all([
    settle(async () => {
      const { Arn } = await new STSClient({}).send(new GetCallerIdentityCommand({}));
      return Arn ? { principalArn: principalOf(Arn) } : undefined;
    }),
    settle(async () => {
      const { iss, sub } = decodeJwt(await exchangeToken());
      return iss && sub ? { issuer: iss, subject: sub, audience: AZURE_EXCHANGE } : undefined;
    }),
    settle(async () => {
      const { client_email } = await new GoogleAuth().getCredentials();
      return client_email ? { serviceAccount: client_email } : undefined;
    }),
  ]);
  return { ...(aws ? { aws } : {}), ...(azureId ? { azure: azureId } : {}), ...(gcp ? { gcp } : {}) };
}
