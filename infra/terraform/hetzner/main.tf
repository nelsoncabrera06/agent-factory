terraform {
  required_version = ">= 1.6"
  required_providers {
    hcloud = {
      source  = "hetznercloud/hcloud"
      version = "~> 1.49"
    }
  }
}

provider "hcloud" {
  token = var.hcloud_token
}

locals {
  labels = {
    managed_by = "agent-factory"
    agent_id   = var.agent_id
    harness    = var.harness
  }
  name = "af-${var.harness}-${substr(replace(var.agent_id, "/[^a-zA-Z0-9]/", ""), 0, 10)}"
}

resource "hcloud_ssh_key" "operator" {
  name       = "${local.name}-operator"
  public_key = var.ssh_public_key
  labels     = local.labels
}

resource "hcloud_firewall" "agent" {
  name   = "${local.name}-fw"
  labels = local.labels

  rule {
    direction  = "in"
    protocol   = "tcp"
    port       = "22"
    source_ips = var.admin_cidrs
  }
  # Sin puertos entrantes extra: el agente sale a Telegram/WhatsApp/API por polling.
}

resource "hcloud_server" "agent" {
  name        = local.name
  image       = "ubuntu-24.04"
  server_type = var.server_type
  location    = var.location
  ssh_keys    = [hcloud_ssh_key.operator.id]
  firewall_ids = [hcloud_firewall.agent.id]
  labels      = local.labels

  # cloud-init: Docker + runtime read-only + volumen /data + worker OpenCode si aplica.
  # El .env y el compose se pasan base64 para evitar problemas de indentación/escape.
  user_data = templatefile("${path.module}/cloud-init.yaml.tftpl", {
    agent_name  = var.agent_name
    harness     = var.harness
    image       = var.image
    env_b64     = base64encode(var.env_file_content)
    compose_b64 = base64encode(var.compose_file_content)
  })

  # Rollback de infraestructura: si el healthcheck de cloud-init falla, el operador
  # simplemente cambia var.image a la versión anterior y vuelve a aplicar (recreate).
  lifecycle {
    create_before_destroy = false
    ignore_changes        = [user_data]
  }
}

output "server_id" {
  value = hcloud_server.agent.id
}

output "ipv4" {
  value = hcloud_server.agent.ipv4_address
}

output "agent_name" {
  value = hcloud_server.agent.name
}
