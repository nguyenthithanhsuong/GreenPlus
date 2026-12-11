import PwaRegister from "./PwaRegister";
import type { Metadata } from "next";
import { Geist } from "next/font/google";
import "leaflet/dist/leaflet.css";
import "./globals.css";
import "../../../packages/support-ui/theme.css";
import "../frontend/shared/shipper-tokens.css";
import ShipperAppearance from "../frontend/shared/ShipperAppearance";
import ShipperThemeBootstrap from "../frontend/shared/ShipperThemeBootstrap";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });

export const metadata: Metadata = {
  manifest: "/manifest.webmanifest",
  applicationName: "GreenPlus Shipper",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "GreenPlus Shipper",
  },
  icons: { icon: "/icons/icon-192.png", apple: "/icons/icon-192.png" },
  title: "GreenPlus - Web Shipper",
  description: "Shipper mobile dashboard for GreenPlus",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi" suppressHydrationWarning>
      <head>
        <ShipperThemeBootstrap />
      </head>
      <body className={geistSans.variable}>
        <PwaRegister>{children}</PwaRegister>
        <ShipperAppearance />
      </body>
    </html>
  );
}
