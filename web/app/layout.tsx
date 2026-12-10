import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

// Single typeface, matching the author's NCC/HPM project's design system —
// hierarchy comes from weight/letter-spacing, not a second serif face (the
// app used to pair Inter with Source Serif 4 for headings/brand; that's gone
// now, see CLAUDE.md).
const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

export const metadata: Metadata = {
  title: "ViralLens — Chat with your documents",
  description: "Upload your documents and ask questions in plain language.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="bg-paper text-ink font-sans antialiased">{children}</body>
    </html>
  );
}
