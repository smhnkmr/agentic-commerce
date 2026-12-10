import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Kettle & Pine in chat: an MCP Apps demo",
  description: "A remote MCP server whose tools render an interactive shop inside the chat, with a text fallback for clients that can't render it.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
