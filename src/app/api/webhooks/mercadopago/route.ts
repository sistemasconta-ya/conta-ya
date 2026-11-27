import { NextResponse } from 'next/server'
import { getMercadoPagoConfig } from '@/lib/mercadopago'

export async function POST(request: Request) {
    const { accessToken } = getMercadoPagoConfig()

    try {
        const body = await request.json().catch(() => null)
        console.log('[Mercado Pago Webhook Event]:', body?.type || body?.action, body?.data?.id)

        return NextResponse.json(
            { received: true, configured: Boolean(accessToken) },
            { status: 200 }
        )
    } catch (err) {
        console.error('Error procesando webhook de Mercado Pago:', err)
        return NextResponse.json({ error: 'Error procesando notificación' }, { status: 500 })
    }
}
