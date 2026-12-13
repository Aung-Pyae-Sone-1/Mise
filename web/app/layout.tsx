import type { Metadata } from "next";
import { Atkinson_Hyperlegible_Next, Geist_Mono, IBM_Plex_Sans, Nunito, Playfair_Display } from "next/font/google";
import { THEME_SCRIPT } from "@/lib/theme";
import "./globals.css";

// The fonts on Settings → Appearance. Each gets its own CSS variable, and
// globals.css picks one by the data-font attribute on <html>. English only, so
// only the Latin letters are loaded. Plex is the default, so it is preloaded;
// the others (preload: false) are downloaded only if someone chooses them.
// Plex Sans has no variable weights: list the ones used.
const plexSans = IBM_Plex_Sans({
  variable: "--font-plex",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});
const nunito = Nunito({ variable: "--font-nunito", subsets: ["latin"], preload: false });
const atkinson = Atkinson_Hyperlegible_Next({ variable: "--font-atkinson", subsets: ["latin"], preload: false });
const playfair = Playfair_Display({ variable: "--font-playfair", subsets: ["latin"], preload: false });

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// "%s · Mise": each page sets its own title, for example "Log in · Mise".
// metadataBase: the site's own address, so the link preview image
// (app/opengraph-image.png) gets a full URL. Set SITE_URL when deploying;
// an empty SITE_URL counts as not set (|| rather than ??), since new URL("") would throw.
export const metadata: Metadata = {
  metadataBase: new URL(process.env.SITE_URL || "http://localhost:3000"),
  title: { default: "Mise", template: "%s · Mise" },
  description: "Restaurant inventory that learns how much of each ingredient every dish really uses.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // suppressHydrationWarning: the theme script adds class="dark" and the
    // data-palette, data-text and data-font attributes to <html> before React
    // starts. That difference is expected (it is one level deep).
    <html
      lang="en"
      className={`${plexSans.variable} ${nunito.variable} ${atkinson.variable} ${playfair.variable} ${geistMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
