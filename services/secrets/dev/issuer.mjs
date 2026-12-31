// Development's stand-in for a Kubernetes cluster's service-account issuer, which development does
// not have. It does what the cluster does for a pod with a projected token: it publishes its keys
// at OIDC discovery (http://secrets-issuer:8080/.well-known/openid-configuration) and writes each
// workload's token, `aud: openbao`, to a file the workload reads — /tokens/<name>.jwt in the
// `kanzo-secrets-tokens` volume. OpenBao's `workload` mount trusts it the way it trusts a cluster,
// so the server logs in identically in both: it reads its file and presents it.
//
// The key is made once and kept in the volume, so a restart of OpenBao keeps trusting it. Each
// token lasts an hour and is rewritten every ten minutes, as the kubelet rotates a projected token:
// a server that read its file once would fail here within the hour, as it would in production.
//
// What would reverse it: a development that runs on Kubernetes (kind, k3d). Then the cluster is the
// issuer and this file goes.
import { generateKeyPairSync, createPrivateKey, createPublicKey, sign } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";

const issuer = process.env.ISSUER ?? "http://secrets-issuer:8080";
// name=subject pairs, one per workload: what a cluster names system:serviceaccount:<ns>:<sa>.
const workloads = (process.env.WORKLOADS ?? "").split(",").filter(Boolean).map((w) => w.split("="));

mkdirSync("/issuer", { recursive: true });
mkdirSync("/tokens", { recursive: true });
if (!existsSync("/issuer/key.pem")) {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  writeFileSync("/issuer/key.pem", privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
}
const key = createPrivateKey(readFileSync("/issuer/key.pem"));
const jwk = { ...createPublicKey(key).export({ format: "jwk" }), kid: "dev", use: "sig", alg: "RS256" };

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
function mint() {
  const now = Math.floor(Date.now() / 1000);
  for (const [name, sub] of workloads) {
    const body = `${b64({ alg: "RS256", typ: "JWT", kid: "dev" })}.${b64({ iss: issuer, sub, aud: ["openbao"], iat: now, exp: now + 3600 })}`;
    // Written beside and renamed over, so a reader never sees half a token.
    writeFileSync(`/tokens/.${name}.jwt`, `${body}.${sign("sha256", Buffer.from(body), key).toString("base64url")}`, { mode: 0o644 });
    renameSync(`/tokens/.${name}.jwt`, `/tokens/${name}.jwt`);
  }
}
mint();
setInterval(mint, 600_000);
for (const [name, sub] of workloads) console.log(`issuer: /tokens/${name}.jwt is ${sub}`);

const routes = {
  "/.well-known/openid-configuration": { issuer, jwks_uri: `${issuer}/keys`, id_token_signing_alg_values_supported: ["RS256"], response_types_supported: ["id_token"], subject_types_supported: ["public"] },
  "/keys": { keys: [jwk] },
};
createServer((req, res) => {
  const body = routes[req.url];
  res.writeHead(body ? 200 : 404, { "content-type": "application/json" }).end(body ? JSON.stringify(body) : "");
}).listen(8080, () => console.log(`issuer: ${issuer}`));
