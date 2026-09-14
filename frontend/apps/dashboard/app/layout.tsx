import type { Metadata } from "next";
import type { ReactNode } from "react";

import { AppProviders } from "../providers/app-providers";
import "./globals.css";

export const metadata: Metadata = {
  title: "AI Business Copilot",
  description: "Admin dashboard for the AI Business Copilot platform."
};

const RootLayout = ({ children }: { children: ReactNode }) => (
  <html lang="en">
    <body>
      <AppProviders>{children}</AppProviders>
    </body>
  </html>
);

export default RootLayout;
