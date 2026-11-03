This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Videollamadas

Las consultas usan LiveKit Cloud. Crea un proyecto y configura estas variables en `.env` y en el proveedor de despliegue:

```env
LIVEKIT_URL="wss://<tu-proyecto>.livekit.cloud"
LIVEKIT_API_KEY="<api-key>"
LIVEKIT_API_SECRET="<api-secret>"
```

La API emite tokens de corta duración solo para el paciente y el profesional asignados a una consulta aceptada o en curso. No expongas `LIVEKIT_API_SECRET` al navegador ni lo subas al repositorio. La cámara y el micrófono requieren permisos del navegador y HTTPS en producción.

Los profesionales registran de forma privada los datos de su cuenta para recibir pagos. La tarifa no se configura desde el onboarding ni desde la edición del perfil; la define Conta YA!.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
