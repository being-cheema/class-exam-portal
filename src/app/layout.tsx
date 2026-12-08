import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Examination",
  robots: { index: false, follow: false },
};

// Fonts come from the computer itself (see --serif / --sans in globals.css): the app works with no internet.
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
