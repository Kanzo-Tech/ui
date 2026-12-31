variable "address" {
  description = "OpenBao, as this one-shot reaches it."
  type        = string
}

variable "provision_token_file" {
  description = "The file holding provision's workload token (openbao.hcl): projected by the cluster, minted in development."
  type        = string
}

variable "server_subject" {
  description = "The application server's workload: a service account's `system:serviceaccount:<namespace>:<name>`."
  type        = string
}
