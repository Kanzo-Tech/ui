# auth-realm: the identity service (services/auth) as code — Terraform with the
# realm and its modules, and the development seed — packaged to run in
# Kubernetes (a deployment's realm/seed Jobs), the same way services/storage
# ships an image. Built with services/auth as the context.
#
# Keycloak, its realm and the clients are declared here; a Job runs
# `terraform -chdir=/auth/realm apply` against the platform's Keycloak, and the
# seed (sh + curl + jq) runs /auth/seed.

# kanzo-ui needs Terraform >= 1.11 (write-only client secrets); compose runs 1.14.
ARG TERRAFORM_VERSION=1.14
FROM hashicorp/terraform:${TERRAFORM_VERSION}

ARG VERSION=unknown
LABEL org.opencontainers.image.title="auth-realm" \
      org.opencontainers.image.description="services/auth (realm Terraform, modules, dev seed) at ${VERSION}" \
      org.opencontainers.image.source="https://github.com/Kanzo-Tech/ui/tree/main/services/auth" \
      org.opencontainers.image.version="${VERSION}"

# The seed is sh + curl + jq.
RUN apk add --no-cache curl jq

COPY realm /auth/realm
COPY modules /auth/modules
COPY seed /auth/seed

# The providers the realm's lock file pins, baked in (downloaded here, before
# the config below points Terraform at the mirror only): the Job runs without
# reaching registry.terraform.io.
# `providers mirror` needs the local modules installed, so it runs on a scratch
# copy after `init -backend=false`, leaving /auth as it ships.
RUN cp -r /auth /tmp/auth \
 && terraform -chdir=/tmp/auth/realm init -backend=false -input=false >/dev/null \
 && terraform -chdir=/tmp/auth/realm providers mirror /opt/terraform/providers \
 && rm -rf /tmp/auth \
 && chmod -R a+rX /auth /opt/terraform
COPY terraformrc /etc/terraformrc
ENV TF_CLI_CONFIG_FILE=/etc/terraformrc

# The Jobs name their own command.
ENTRYPOINT []
CMD ["terraform", "version"]
