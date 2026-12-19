variable "project_id" {
  type        = string
  description = "ID del proyecto GCP (ej. agent-factory-nc-2026)"
}

variable "region" {
  type        = string
  default     = "us-central1"
  description = "Región Always Free: us-central1 | us-west1 | us-east1"
}

variable "zone" {
  type        = string
  default     = "us-central1-a"
  description = "Zona de la VM (debe pertenecer a var.region)"
}

variable "agent_id" {
  type        = string
  description = "ID del agente en Agent Factory"
}

variable "harness" {
  type        = string
  default     = "zeroclaw"
  description = "picoclaw | zeroclaw"
}

variable "image" {
  type        = string
  default     = "ghcr.io/nelsoncabrera06/agent-zeroclaw:0.9.1"
  description = "Imagen OCI del harness (GHCR pública, multi-arch)"
}

variable "machine_type" {
  type        = string
  default     = "e2-micro"
  description = "e2-micro (Always Free, Pico/ZeroClaw) | e2-medium (OpenClaw, 4 GB) | e2-standard-2 (Hermes, 8 GB). Lo setea el provisioner según harness."
}

variable "disk_size_gb" {
  type        = number
  default     = 30
  description = "Disco pd-standard (30 GB cubierto por Always Free)"
}

variable "ssh_user" {
  type        = string
  default     = "ubuntu"
  description = "Usuario SSH de la imagen Ubuntu"
}

variable "ssh_public_key" {
  type        = string
  description = "Clave pública SSH del operador (~/.ssh/id_ed25519.pub)"
}

variable "ssh_source_cidr" {
  type        = string
  default     = "0.0.0.0/0"
  description = "Rango permitido para SSH (recomendado restringir a tu IP)"
}

variable "env_file_content" {
  type        = string
  sensitive   = true
  description = "Contenido del .env del agente"
}

variable "compose_file_content" {
  type        = string
  description = "Contenido del docker-compose.yml del agente"
}
