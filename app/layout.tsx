import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

// Display face — used for headlines. Only weight in the file drop is Regular.
const callFourL = localFont({
  src: "./fonts/CallFour-L-Regular.ttf",
  variable: "--font-display",
  display: "swap",
});

// Body face — used for everything else. WOFF2 first, TTF fallback.
const callFourS = localFont({
  src: [
    {
      path: "./fonts/CallFour-S-Regular.woff2",
      weight: "400",
      style: "normal",
    },
    {
      path: "./fonts/CallFour-S-Italic.woff2",
      weight: "400",
      style: "italic",
    },
  ],
  variable: "--font-sans",
  display: "swap",
});

export const metadata: Metadata = {
  title: "StickerPack — turn any photo into a sticker",
  description:
    "Upload a photo. We cut the subject out, wrap it in a chunky white outline, and dither it into a sticker you can post anywhere. Free.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      className={`${callFourL.variable} ${callFourS.variable} h-full antialiased`}
      // Force light-mode form controls / scrollbars regardless of OS preference
      style={{ colorScheme: "light" }}
    >
      <body className="min-h-full flex flex-col bg-bg text-ink">
        {children}
      </body>
    </html>
  );
}
