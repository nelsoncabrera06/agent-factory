output "url" {
  value       = "ssh ubuntu@${hcloud_server.agent.ipv4_address}"
  description = "Acceso SSH de operador (sólo desde admin_cidrs)"
}
