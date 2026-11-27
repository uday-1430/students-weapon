import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: "Students Weapon",
    template: "%s | Students Weapon",
  },
  description:
    "Students Weapon — AI study companion for PDF topics, summaries, Easy Mode Q&A, screenshot text editing, PDF compression, and exam question prediction.",
  applicationName: "Students Weapon",
  keywords: [
    "Students Weapon",
    "AI study assistant",
    "PDF summarizer",
    "exam question predictor",
    "screenshot text editor",
    "PDF compressor",
  ],
  openGraph: {
    title: "Students Weapon",
    description:
      "AI study companion for PDF topics, summaries, Easy Mode Q&A, screenshot text editing, PDF compression, and exam prediction.",
    siteName: "Students Weapon",
    type: "website",
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}