import type { Metadata, Viewport } from "next";
import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/manrope";
import "@fontsource/noto-sans-myanmar/400.css";
import "@fontsource/noto-sans-myanmar/600.css";
import "@fontsource/noto-sans-myanmar/700.css";
import "./globals.css";
import "./app.css";
import "./detail.css";
import "./recall.css";
import "./quick-save.css";
import { PwaRegister } from "@/components/PwaRegister";
import { ToastProvider } from "@/components/Toast";

export const metadata: Metadata = {
  title: {
    default: "SaveLink — Save any link. Keep the idea.",
    template: "%s · SaveLink",
  },
  description:
    "Save videos, reels, and articles from anywhere. SaveLink turns them into searchable summaries, keywords, and shared libraries for you and your friends.",
  applicationName: "SaveLink",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "SaveLink",
  },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#173F35",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>
        <ToastProvider>
          <PwaRegister />
          {children}
        </ToastProvider>
      </body>
    </html>
  );
}
