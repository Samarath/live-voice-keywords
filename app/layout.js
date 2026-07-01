import "./globals.css";

export const metadata = {
  title: "Voice Keywords",
  description: "VAD + Groq Whisper keyword extractor",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
