import { auth } from '@clerk/nextjs/server'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { reconcileMercadoPagoPayment } from '@/lib/mercadopago'

export const dynamic = 'force-dynamic'

export async function GET(
    request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    const { userId } = await auth()
    if (!userId) {
        return NextResponse.json({ error: 'No autenticado' }, { status: 401 })
    }

    const { id } = await params
    const { searchParams } = new URL(request.url)
    const paymentId = searchParams.get('paymentId')

    const profile = await prisma.profile.findUnique({
        where: { clerkId: userId },
        select: { id: true },
    })

    if (!profile) {
        return NextResponse.json({ error: 'Perfil no encontrado' }, { status: 404 })
    }

    let appointment = await prisma.appointment.findUnique({
        where: { id },
        select: {
            id: true,
            patientId: true,
            professionalId: true,
            status: true,
            startedAt: true,
            transaction: {
                select: {
                    status: true,
                },
            },
        },
    })

    if (
        !appointment ||
        (appointment.patientId !== profile.id && appointment.professionalId !== profile.id)
    ) {
        return NextResponse.json({ error: 'Consulta no encontrada' }, { status: 404 })
    }

    if (appointment.status === 'PENDING_PAYMENT' && paymentId && paymentId !== 'null') {
        await reconcileMercadoPagoPayment(paymentId, { appointmentIdHint: id })
        appointment = await prisma.appointment.findUnique({
            where: { id },
            select: {
                id: true,
                patientId: true,
                professionalId: true,
                status: true,
                startedAt: true,
                transaction: {
                    select: {
                        status: true,
                    },
                },
            },
        })
    }

    if (!appointment) {
        return NextResponse.json({ error: 'Consulta no encontrada' }, { status: 404 })
    }

    return NextResponse.json(
        {
            status: appointment.status,
            startedAt: appointment.startedAt,
            transactionStatus: appointment.transaction?.status ?? null,
        },
        { headers: { 'Cache-Control': 'no-store' } }
    )
}
