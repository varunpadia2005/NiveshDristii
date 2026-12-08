import type { Metadata } from "next";
import "./globals.css";
import { FundProvider } from "./providers";
import { MotionProvider } from "@/lib/motion";
import { AuthGate } from "@/components/auth/AuthGate";

export const metadata: Metadata = {
  title: "NiveshDristi — educational research tool",
  description: "Read-only portfolio research over honest, stored data.",
};

export default function RootLayout(
  { children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <MotionProvider><AuthGate><FundProvider>{children}</FundProvider></AuthGate></MotionProvider>
      </body>
    </html>
  );
}
