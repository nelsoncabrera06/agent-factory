variable "compartment_id" {
  type        = string
  description = "OCID del compartment (root o uno dedicado a pruebas)"
}

variable "agent_id" {
  type        = string
  description = "ID del agente en Agent Factory"
}

variable "harness" {
  type        = string
  default     = "picoclaw"
  description = "picoclaw | zeroclaw | openclaw | hermes"
}

variable "image" {
  type        = string
  default     = "ghcr.io/nelsoncabrera06/agent-picoclaw:latest"
  description = "Imagen OCI del harness"
}

variable "shape" {
  type        = string
  default     = "VM.Standard.A1.Flex"
  description = "VM.Standard.A1.Flex (ARM Always Free: hasta 4 OCPU / 24 GB sumando instancias) o VM.Standard.E2.1.Micro (x86 Always Free)"
}

variable "ocpus" {
  type        = number
  default     = 1
  description = "OCPU para A1.Flex (máx. 4 en Always Free)"
}

variable "memory_in_gbs" {
  type        = number
  default     = 6
  description = "RAM en GB para A1.Flex (máx. 24 en Always Free)"
}

variable "ssh_public_key" {
  type        = string
  description = "Clave pública SSH del operador"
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
