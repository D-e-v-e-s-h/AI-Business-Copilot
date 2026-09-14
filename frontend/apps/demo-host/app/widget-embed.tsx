"use client";

import Script from "next/script";
import { useCallback, useState } from "react";

import { testSession } from "../lib/test-session";

/**
 * Loads `/widget.js` the way a customer would - a plain script tag - and calls
 * the public `AIBusinessCopilot.init(config)` once it is on the page.
 *
 * `tokenProvider` here is the simulated customer application handing over the
 * session it already has. It reads a fixture; it does not authenticate anyone.
 */

interface WidgetGlobal {
  init: (config: {
    applicationId: string;
    tokenProvider: () => Promise<string>;
    apiBaseUrl?: string;
    position?: "bottom-right" | "bottom-left";
  }) => void;
}

declare global {
  interface Window {
    AIBusinessCopilot?: WidgetGlobal;
  }
}

export const WidgetEmbed = () => {
  const [status, setStatus] = useState<"loading" | "ready" | "unavailable">("loading");

  const handleReady = useCallback(() => {
    const widget = window.AIBusinessCopilot;

    if (widget === undefined) {
      setStatus("unavailable");
      return;
    }

    widget.init({
      applicationId: testSession.applicationId,
      apiBaseUrl: testSession.apiBaseUrl,
      tokenProvider: async () => {
        if (testSession.token === null) {
          throw new Error(
            "No development token configured. Set NEXT_PUBLIC_DEMO_CUSTOMER_TOKEN to a JWT signed " +
              "with the backend's MAIN_APP_JWT_SECRET, as a real customer application would issue."
          );
        }

        return testSession.token;
      }
    });

    setStatus("ready");
  }, []);

  return (
    <>
      <Script src="/widget.js" strategy="afterInteractive" onReady={handleReady} onError={() => { setStatus("unavailable"); }} />
      <p>
        Widget status: <strong>{status}</strong>
        {status === "unavailable" ? (
          <>
            {" — "}
            <code>public/widget.js</code> is missing. Build it with{" "}
            <code>pnpm --filter @copilot/widget build</code>, then <code>pnpm --filter @copilot/demo-host copy:widget</code>.
          </>
        ) : null}
      </p>
    </>
  );
};
