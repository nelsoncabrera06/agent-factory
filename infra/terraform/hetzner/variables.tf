variable "hcloud_token" {
  type        = string
  sensitive   = true
  description = "Token de API de Hetzner Cloud (proyecto donde se crean los agentes)"
}

variable "agent_id" {
  type        = string
  description = "ID del agente en Agent Factory (se usa para labels, nombres y nombre del volumen /data)"
}

variable "agent_name" {
  type        = string
  description = "Nombre legible del agente (sólo para labels/descripción)"
}

variable "harness" {
  type        = string
  description = "picoclaw | zeroclaw | openclaw | hermes"
  validation {
    condition     = contains(["picoclaw", "zeroclaw", "openclaw", "hermes"], var.harness)
    error_message = "harness debe ser picoclaw, zeroclaw, openclaw o hermes."
  }
}

variable "image" {
  type        = string
  default     = "ghcr.io/nelsoncabrera06/agent-picoclaw:latest"
  description = "Imagen OCI del harness (pinneá versión exacta en producción, ej. :1.4.2)"
}

variable "location" {
  type        = string
  default     = "fsn1"
  description = "fsn1 (Falkenstein) | nbg1 (Nuremberg) | hel1 (Helsinki)"
}

variable "server_type" {
  type        = string
  default     = "cax11"
  description = "cax11 (2 vCPU ARM / 4 GB, ~€3.79/mes) | cax21 (4 vCPU / 8 GB). Para hermes + browser usar cax21."
}

variable "plan_memory_mb" {
  type        = number
  default     = 512
  description = "Límite de RAM del contenedor del agente (se aplica en docker-compose)"
}

variable "admin_cidrs" {
  type        = list(string)
  default     = ["0.0.0.0/0"]
  description = "CIDRs permitidos para SSH. En producción restringir a la IP del operador o Tailscale."
}

variable "ssh_public_key" {
  type        = string
  description = "Clave pública SSH del operador (sin ~/.ssh/id_ed25519)"
}

variable "env_file_content" {
  type        = string
  sensitive   = true
  description = "Contenido completo del .env del agente (generado por Agent Factory)"
}

variable "compose_file_content" {
  type        = string
  description = "Contenido completo del docker-compose.yml del agente (generado por Agent Factory)"
}
