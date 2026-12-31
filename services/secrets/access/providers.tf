provider "vault" {
  address = var.address
  # The provider's default is a child token made from the login's; `provision` may not create
  # tokens, and has no need to.
  skip_child_token = true
  auth_login_jwt {
    mount = "workload"
    role  = "provision"
    jwt   = trimspace(file(var.provision_token_file))
  }
}
