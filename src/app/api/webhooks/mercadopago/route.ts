import { NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { reconcileMercadoPagoPayment } from '@/lib/mercadopago'

export async function POST(request: Request) {
    try {
        const { searchParams } = new URL(request.url)
        const body = await request.json().catch(() => null)

        const eventType =
            body?.type ||
            searchParams.get('type') ||
            searchParams.get('topic') ||
            ''

        const paymentId =
            body?.data?.id ||
            searchParams.get('data.id') ||
            searchParams.get('id') ||
            ''

        const collectorMpUserId = body?.user_id ? String(body.user_id) : null

        if (eventType !== 'payment' || !paymentId) {
            return NextResponse.json({ received: true, ignored: true }, { status: 200 })
        }

        const result = await reconcileMercadoPagoPayment(String(paymentId), {
            collectorMpUserId,
        })

        if (result.ok) {
            revalidatePath('/dashboard')
            revalidatePath('/appointments')
            if (result.appointmentId) {
                revalidatePath('/booking/payment')
                revalidatePath(`/call/${result.appointmentId}`)
            }
        } else {
            console.warn('[Mercado Pago Webhook] No se pudo reconciliar el pago:', {
                paymentId,
                reason: result.reason,
            })
        }

        return NextResponse.json({ received: true, ...result }, { status: 200 })
    } catch (err) {
        console.error('Error procesando webhook de Mercado Pago:', err)
        return NextResponse.json({ error: 'Error procesando notificación' }, { status: 500 })
    }
}
