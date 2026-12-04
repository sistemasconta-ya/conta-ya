import { clerkMiddleware } from '@clerk/nextjs/server'
import { NextResponse } from 'next/server'

export default clerkMiddleware((_auth, request) => {
    const requestHeaders = new Headers(request.headers)
    requestHeaders.set('x-pathname', request.nextUrl.pathname)

    return NextResponse.next({
        request: {
            headers: requestHeaders,
        },
    })
})

export const config = {
    matcher: [
        // Omitir archivos estáticos y rutas internas de Next.js
        '/((?!_next|[^?]*\\.[\\w]+$ opacity).*)',
        // Ejecutar el middleware para rutas de la app y llamadas de API
        '/(api|trpc)(.*)',
    ],
}
