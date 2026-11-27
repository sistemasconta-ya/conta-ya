import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getMercadoPagoConfig, getMercadoPagoRedirectUri } from '@/lib/mercadopago'

export async function GET(request: Request) {
    const { searchParams } = new URL(request.url)
    const code = searchParams.get('code')
    const state = searchParams.get('state')
    const error = searchParams.get('error')

    if (error) {
        console.error('Mercado Pago OAuth error retornado:', error)
        return NextResponse.redirect(new URL('/profile?mp_error=access_denied', request.url))
    }

    if (!code || !state) {
        return NextResponse.redirect(new URL('/profile?mp_error=missing_code', request.url))
    }

    let parsedState: { userId: string; profileId: string } | null = null
    try {
        parsedState = JSON.parse(Buffer.from(state, 'base64url').toString('utf-8'))
    } catch (e) {
        console.error('Error parseando state en callback de Mercado Pago:', e)
        return NextResponse.redirect(new URL('/profile?mp_error=invalid_state', request.url))
    }

    if (!parsedState?.profileId) {
        return NextResponse.redirect(new URL('/profile?mp_error=invalid_state', request.url))
    }

    const { clientId, clientSecret } = getMercadoPagoConfig()

    if (!clientId || !clientSecret) {
        console.error('Faltan credenciales de Mercado Pago (CLIENT_ID / CLIENT_SECRET) en variables de entorno')
        return NextResponse.redirect(new URL('/profile?mp_error=missing_config', request.url))
    }

    const redirectUri = getMercadoPagoRedirectUri(request.url)

    try {
        const tokenResponse = await fetch('https://api.mercadopago.com/oauth/token', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                client_secret: clientSecret,
                client_id: clientId,
                grant_type: 'authorization_code',
                code,
                redirect_uri: redirectUri,
            }),
        })

        if (!tokenResponse.ok) {
            const errText = await tokenResponse.text()
            console.error('Error intercambiando código OAuth en Mercado Pago:', tokenResponse.status, errText)
            return NextResponse.redirect(new URL('/profile?mp_error=token_exchange_failed', request.url))
        }

        const data = await tokenResponse.json()
        const { access_token, refresh_token, user_id, expires_in } = data

        const expiresAt = expires_in ? new Date(Date.now() + Number(expires_in) * 1000) : null

        await prisma.professionalProfile.update({
            where: { profileId: parsedState.profileId },
            data: {
                mpUserId: user_id ? String(user_id) : null,
                mpAccessToken: access_token,
                mpRefreshToken: refresh_token || null,
                mpTokenExpiresAt: expiresAt,
            },
        })

        return NextResponse.redirect(new URL('/profile?mp_connected=true', request.url))
    } catch (err) {
        console.error('Excepción al conectar cuenta de Mercado Pago:', err)
        return NextResponse.redirect(new URL('/profile?mp_error=server_error', request.url))
    }
}
