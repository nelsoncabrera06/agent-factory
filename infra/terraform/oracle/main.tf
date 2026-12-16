# Oracle Cloud Always Free — entorno de PRUEBAS a costo $0.
# Ideado para validar harness/imágenes y destruir la instancia al terminar (terraform destroy).
# Requiere CLI/credenciales OCI configuradas (API key + tenancy_ocid + user_ocid + fingerprint).
terraform {
  required_version = ">= 1.6"
  required_providers {
    oci = {
      source  = "oracle/oci"
      version = "~> 6.0"
    }
  }
}

provider "oci" {
  # Configuración vía ~/.oci/config o variables OCI_* (no hardcodear credenciales)
}

data "oci_identity_availability_domains" "ads" {
  compartment_id = var.compartment_id
}

data "oci_core_images" "ubuntu_arm" {
  compartment_id           = var.compartment_id
  operating_system         = "Canonical Ubuntu"
  operating_system_version = "24.04"
  shape                    = var.shape
  sort_by                  = "TIMECREATED"
  sort_order               = "DESC"
}

resource "oci_core_vcn" "agent" {
  compartment_id = var.compartment_id
  display_name   = "af-${var.harness}-vcn"
  cidr_blocks    = ["10.42.0.0/16"]
}

resource "oci_core_internet_gateway" "agent" {
  compartment_id = var.compartment_id
  vcn_id         = oci_core_vcn.agent.id
  display_name   = "af-igw"
}

resource "oci_core_route_table" "agent" {
  compartment_id = var.compartment_id
  vcn_id         = oci_core_vcn.agent.id
  display_name   = "af-rt"
  route_rules {
    destination       = "0.0.0.0/0"
    network_entity_id = oci_core_internet_gateway.agent.id
  }
}

resource "oci_core_subnet" "agent" {
  compartment_id      = var.compartment_id
  vcn_id              = oci_core_vcn.agent.id
  display_name        = "af-public-subnet"
  cidr_block          = "10.42.1.0/24"
  route_table_id      = oci_core_route_table.agent.id
  security_list_ids   = [oci_core_vcn.agent.default_security_list_id]
}

resource "oci_core_instance" "agent" {
  compartment_id      = var.compartment_id
  availability_domain = data.oci_identity_availability_domains.ads.availability_domains[0].name
  display_name        = "af-${var.harness}-${substr(var.agent_id, 0, 8)}"
  shape               = var.shape

  dynamic "shape_config" {
    for_each = startswith(var.shape, "VM.Standard.A1") ? [1] : []
    content {
      ocpus         = var.ocpus
      memory_in_gbs = var.memory_in_gbs
    }
  }

  source_details {
    source_type = "image"
    source_id   = data.oci_core_images.ubuntu_arm.images[0].id
    # Ubuntu 24.04 ARM no tiene boot volume Always Free en todas las regiones: usar el mínimo de 50 GB
  }

  metadata = {
    ssh_authorized_keys = var.ssh_public_key
    user_data = base64encode(templatefile("${path.module}/cloud-init.yaml.tftpl", {
      harness       = var.harness
      image         = var.image
      env_content   = var.env_file_content
      compose_content = var.compose_file_content
    }))
  }

  lifecycle {
    ignore_changes = [metadata, source_details]
  }
}

output "public_ip" {
  value = oci_core_instance.agent.public_ip
}
