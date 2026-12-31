terraform {
  required_version = ">= 1.11"
  required_providers {
    # HashiCorp's provider speaks OpenBao's API, which is Vault's: OpenBao publishes no provider of
    # its own. What would reverse it: one that does, or a resource here that the two APIs answer
    # differently.
    vault = {
      source  = "hashicorp/vault"
      version = "~> 5.0"
    }
  }
  backend "local" {}
}
