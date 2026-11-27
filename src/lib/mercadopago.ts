/**
 * Utilidad unificada para credenciales y configuración de Mercado Pago Marketplace.
 * Soporta de forma transparente los prefijos MERCADOPAGO_* y MP_*,
 * sanitizando espacios, comillas accidentales y trailing slashes.
 */

export interface MercadoPagoConfig {
    clientId: string | undefined
    clientSecret: string | undefined
    accessToken: string | undefined
    appUrl: string
}

export function getMercadoPagoConfig(): MercadoPagoConfig {
    const clean = (val: string | undefined) => {
        if (!val) return undefined
        const trimmed = val.trim()
        // Remover comillas envolventes si fueron añadidas por error en el .env
        return trimmed.replace(/^["'](.*)["']$/, '$1').trim() || undefined
    }

    const clientId = clean(
        process.env.MERCADOPAGO_CLIENT_ID ||
        process.env.MP_CLIENT_ID ||
        process.env.MERCADOPAGO_APP_ID
    )

    const clientSecret = clean(
        process.env.MERCADOPAGO_CLIENT_SECRET ||
        process.env.MP_CLIENT_SECRET
    )

    const accessToken = clean(
        process.env.MERCADOPAGO_ACCESS_TOKEN ||
        process.env.MP_ACCESS_TOKEN
    )

    const rawAppUrl =
        process.env.NEXT_PUBLIC_APP_URL ||
        (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : 'http://localhost:3000')

    const appUrl = (clean(rawAppUrl) || 'http://localhost:3000').replace(/\/$/, '')

    return {
        clientId,
        clientSecret,
        accessToken,
        appUrl,
    }
}

/**
 * Retorna la URL de callback OAuth para Mercado Pago
 */
export function getMercadoPagoRedirectUri(requestUrl?: string): string {
    const { appUrl } = getMercadoPagoConfig()

    if (requestUrl) {
        try {
            const url = new URL(requestUrl)
            // Si la petición se origina en localhost, usamos el origen local para desarrollo
            if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') {
                return `${url.origin}/api/mercadopago/callback`
            }
        } catch {
            // fallback a appUrl
        }
    }

    return `${appUrl}/api/mercadopago/callback`
}
