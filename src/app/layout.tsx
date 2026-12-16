import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { ClerkProvider } from "@clerk/nextjs";
import { esES } from "@clerk/localizations";
import "@livekit/components-styles";
import "./globals.css";

const inter = Inter({ subsets: ["latin"] });

const appUrl = (
  process.env.NEXT_PUBLIC_APP_URL ||
  (process.env.VERCEL_URL
    ? `https://${process.env.VERCEL_URL}`
    : "http://localhost:3000")
)
  .trim()
  .replace(/\/$/, "");

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#064e3b" },
    { media: "(prefers-color-scheme: dark)", color: "#050708" },
  ],
};

export const metadata: Metadata = {
  metadataBase: new URL(appUrl),
  title: {
    default: "Conta YA! — Contención emocional inmediata, 24/7",
    template: "%s | Conta YA!",
  },
  description:
    "Conectá en minutos con psicólogos, acompañantes terapéuticos, coaches y estudiantes avanzados verificados. Atención emocional en tiempo real, segura y confidencial.",
  applicationName: "Conta YA!",
  keywords: [
    "Conta YA",
    "salud mental",
    "psicólogos online",
    "contención emocional",
    "acompañante terapéutico",
    "videollamada psicológica",
    "atención inmediata",
  ],
  manifest: "/site.webmanifest",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/favicon-96x96.png", type: "image/png", sizes: "96x96" },
      { url: "/web-app-manifest-192x192.png", type: "image/png", sizes: "192x192" },
    ],
    shortcut: ["/favicon.ico"],
    apple: [
      { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Conta YA!",
  },
  formatDetection: {
    telephone: false,
  },
  openGraph: {
    type: "website",
    locale: "es_AR",
    url: "/",
    siteName: "Conta YA!",
    title: "Conta YA! — Contención emocional inmediata, 24/7",
    description:
      "Conectá en minutos con psicólogos, acompañantes terapéuticos y especialistas en salud mental verificados. Sesiones seguras por videollamada.",
  },
  twitter: {
    card: "summary_large_image",
    title: "Conta YA! — Contención emocional inmediata, 24/7",
    description:
      "Conectá en minutos con profesionales de la salud mental verificados. Atención por videollamada en tiempo real.",
  },
  robots: {
    index: true,
    follow: true,
  },
};

const customSpanish = {
  ...esES,
  signIn: {
    ...esES.signIn,
    start: {
      ...esES.signIn?.start,
      actionText: "¿Aún no tenés cuenta?",
      actionLink: "Registrarme",
    },
  },
  signUp: {
    ...esES.signUp,
    start: {
      ...esES.signUp?.start,
      actionText: "¿Ya tenés cuenta?",
      actionLink: "Iniciar sesión",
    },
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <ClerkProvider
      localization={customSpanish}
      appearance={{
        variables: {
          colorPrimary: "var(--primary)",
          colorBackground: "var(--surface)",
          colorNeutral: "var(--foreground)",
          borderRadius: "1rem",
        },
        elements: {
          formFieldInput:
            "bg-slate-50 border-slate-200 text-slate-900 focus:border-emerald-800",
        },
      }}
    >
      <html lang="es">
        <body className={inter.className}>{children}</body>
      </html>
    </ClerkProvider>
  );
}
