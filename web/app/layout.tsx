import type { Metadata } from "next";
import { Geist_Mono, IBM_Plex_Sans } from "next/font/google";
import "./globals.css";

// shadcn's globals.css reads the body font from --font-sans, so the font
// must set that variable. Plex Sans has no variable weights: list the ones used.
const plexSans = IBM_Plex_Sans({
  variable: "--font-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// "%s · Mise": each page sets its own title, for example "Log in · Mise".
export const metadata: Metadata = {
  title: { default: "Mise", template: "%s · Mise" },
  description: "Restaurant inventory that learns how much of each ingredient every dish really uses.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${plexSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
