import type { ReactNode } from "react";
import "./globals.css";

export const metadata = {
  title: "Kettle & Pine MCP server",
  description: "A demo remote MCP server for a made-up coffee-gear store.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
