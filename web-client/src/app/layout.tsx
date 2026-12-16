import PwaRegister from "./PwaRegister";
import type { Metadata } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "./globals.css";
import "../../../packages/support-ui/theme.css";
import "../../frontend/shared/customer-typography.css";
import ThemePreferences from "../../../packages/support-ui/ThemePreferences";
import ThemeBootstrap from "../../../packages/support-ui/ThemeBootstrap";
import { AppProviders } from "./providers";
import CustomerAssistant from "../../frontend/ai/CustomerAssistant";
import CustomerShell from "../../frontend/shared/components/CustomerShell";

export const metadata: Metadata = {
  manifest: "/manifest.webmanifest",
  applicationName: "GreenPlus Customer",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "GreenPlus Customer",
  },
  icons: { icon: "/icons/icon-192.png", apple: "/icons/icon-192.png" },
  title: "GreenPlus - Web Client",
  description: "GreenPlus - Grocery shopping and organic produce",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi" suppressHydrationWarning>
      <head><ThemeBootstrap /></head>
      <body
        className={`${GeistSans.variable} ${GeistMono.variable} antialiased`}
      >
        <PwaRegister />
        <AppProviders>
          <CustomerShell>{children}</CustomerShell>
          <CustomerAssistant />
        </AppProviders>
        <ThemePreferences control={false} />
      </body>
    </html>
  );
}
