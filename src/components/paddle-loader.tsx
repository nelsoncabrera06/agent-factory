"use client";

import Script from "next/script";
import { useCallback, useRef, useState } from "react";

type PaddleEvent = { name?: string };

declare global {
  interface Window {
    Paddle?: {
      Environment?: { set: (env: string) => void };
      Initialize: (opts: Record<string, unknown>) => void;
    };
  }
}

/**
 * Carga Paddle.js para que los links de checkout (`...? _ptxn=txn_...`)
 * abran el overlay de Paddle automáticamente. Se usa en la página que
 * configuramos como Default payment link en Paddle.
 */
export function PaddleLoader({ token, sandbox }: { token: string; sandbox: boolean }) {
  const inited = useRef(false);
  const [paid, setPaid] = useState(false);

  const init = useCallback(() => {
    const Paddle = window.Paddle;
    if (!Paddle || !token || inited.current) return;
    inited.current = true;
    try {
      if (sandbox) Paddle.Environment?.set("sandbox");
      Paddle.Initialize({
        token,
        eventCallback: (ev: PaddleEvent) => {
          if (ev?.name === "checkout.completed") {
            setPaid(true);
            // Dar tiempo a que llegue el webhook y volver a facturación sin el ?_ptxn.
            setTimeout(() => {
              window.location.href = "/dashboard/billing";
            }, 2500);
          }
        },
      });
    } catch (e) {
      console.error("[paddle] init:", e);
    }
  }, [token, sandbox]);

  if (!token) return null;
  return (
    <>
      <Script src="https://cdn.paddle.com/paddle/v2/paddle.js" strategy="afterInteractive" onLoad={init} onReady={init} />
      {paid && (
        <div className="fixed bottom-4 right-4 z-50 rounded-xl border border-emerald-500/30 bg-[#0d0f1a] px-4 py-3 text-sm text-emerald-200 shadow-2xl">
          Pago completado. Actualizando tu facturación…
        </div>
      )}
    </>
  );
}
