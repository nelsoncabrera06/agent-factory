import type { Metadata } from "next";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Agent Factory — Tu agente 24/7 en la nube, con el modelo que quieras",
  description:
    "Alojamos PicoClaw, ZeroClaw, OpenClaw o Hermes por vos. Elegís el harness, conectás tu modelo favorito (BYOK o créditos) y en 2 minutos está online en Telegram, WhatsApp o Discord.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      <body className="min-h-screen font-sans antialiased">
        {children}
        <Analytics />
      </body>
    </html>
  );
}
