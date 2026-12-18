export type Role = "admin" | "user" | "demo";

/** Proveedores de desarrollo/pruebas que solo puede usar el admin (usan credenciales locales). */
export const ADMIN_ONLY_PROVIDERS = new Set(["local", "homelab", "gcp"]);

export function isAdminRole(role: string | null | undefined): boolean {
  return role === "admin";
}

/** Cuenta de invitado: puede navegar todo el panel, pero es solo lectura. */
export function isDemoRole(role: string | null | undefined): boolean {
  return role === "demo";
}

/** ¿Puede este rol desplegar en este tipo de proveedor? */
export function canUseProvider(role: string | null | undefined, provider: string): boolean {
  if (isDemoRole(role)) return false;
  if (isAdminRole(role)) return true;
  return !ADMIN_ONLY_PROVIDERS.has(provider);
}
