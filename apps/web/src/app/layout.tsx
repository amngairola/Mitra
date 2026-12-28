import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AppProviders } from "@/providers/app-providers";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Mitraa — Job Application & Networking Workspace",
    template: "%s | Mitraa",
  },
  description:
    "Mitraa helps job seekers track applications, discover public contacts, craft personalized outreach, and publish shareable developer portfolios.",
  openGraph: {
    title: "Mitraa — Job Application & Networking Workspace",
    description:
      "Track applications, manage referral contacts, craft personalized emails, and publish your shareable portfolio.",
    siteName: "Mitraa",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Mitraa — Job Application & Networking Workspace",
    description:
      "Track applications, manage referral contacts, craft personalized emails, and publish your shareable portfolio.",
  },
};

interface RootLayoutProps {
  children: ReactNode;
}

export default function RootLayout({ children }: RootLayoutProps) {
  return (
    <html lang="en" className="dark">
      <body className="bg-background text-foreground">
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
