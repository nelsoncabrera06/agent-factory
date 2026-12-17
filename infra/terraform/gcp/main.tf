# Google Cloud — e2-micro Always Free (us-central1/us-west1/us-east1) para pruebas $0.
# 1 vCPU compartida, 1 GB RAM, 30 GB pd-standard. Alcanza para PicoClaw / ZeroClaw.
# Destruir al terminar: terraform destroy
terraform {
  required_version = ">= 1.6"
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 6.0"
    }
  }
}

provider "google" {
  project = var.project_id
  region  = var.region
  zone    = var.zone
}

resource "google_compute_firewall" "ssh" {
  name    = "af-${var.harness}-${substr(var.agent_id, 0, 8)}-ssh"
  network = "default"
  allow {
    protocol = "tcp"
    ports    = ["22"]
  }
  source_ranges = [var.ssh_source_cidr]
  target_tags   = ["af-agent"]
}

resource "google_compute_instance" "agent" {
  name         = "af-${var.harness}-${substr(var.agent_id, 0, 8)}"
  machine_type = var.machine_type
  zone         = var.zone
  tags         = ["af-agent"]

  boot_disk {
    initialize_params {
      image = data.google_compute_image.ubuntu.self_link
      size  = var.disk_size_gb
      type  = "pd-standard"
    }
  }

  network_interface {
    network = "default"
    access_config {}
  }

  metadata = {
    ssh-keys = "${var.ssh_user}:${var.ssh_public_key}"
  }

  metadata_startup_script = templatefile("${path.module}/startup-script.sh.tftpl", {
    harness         = var.harness
    image           = var.image
    env_content     = var.env_file_content
    compose_content = var.compose_file_content
  })

  allow_stopping_for_update = true
}

data "google_compute_image" "ubuntu" {
  project = "ubuntu-os-cloud"
  family  = "ubuntu-2404-lts-amd64"
}

output "public_ip" {
  value = google_compute_instance.agent.network_interface[0].access_config[0].nat_ip
}

output "ssh_cmd" {
  value = "ssh ${var.ssh_user}@${google_compute_instance.agent.network_interface[0].access_config[0].nat_ip}"
}
