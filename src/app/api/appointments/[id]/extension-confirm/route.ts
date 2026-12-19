import { auth } from '@clerk/nextjs/server'
import { revalidatePath } from 'next/cache'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { reconcileMercadoPagoPayment } from '@/lib/mercadopago'
import { getAppointmentEffectiveEndsAt } from '@/lib/pricing'

export async function POST(
    request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    const { userId } = await auth()
    if (!userId) {
        return NextResponse.json({ error: 'No autenticado' }, { status: 401 })
    }

    const { id } = await params
    const body = await request.json().catch(() => ({}))
    const paymentId = body?.paymentId ? String(body.paymentId).trim() : null
    const mpStatusParam = body?.mpStatus ? String(body.mpStatus).trim() : null

    const profile = await prisma.profile.findUnique({
        where: { clerkId: userId },
        select: { id: true },
    })

    if (!profile) {
        return NextResponse.json({ error: 'Perfil no encontrado' }, { status: 404 })
    }

    const appointment = await prisma.appointment.findUnique({
        where: { id },
        select: {
            id: true,
            patientId: true,
            professionalId: true,
            startedAt: true,
            endsAt: true,
            durationMinutes: true,
            extensionCount: true,
        },
    })

    if (
        !appointment ||
        (appointment.patientId !== profile.id && appointment.professionalId !== profile.id)
    ) {
        return NextResponse.json({ error: 'Consulta no encontrada' }, { status: 404 })
    }

    if (mpStatusParam === 'failure' || mpStatusParam === 'rejected' || mpStatusParam === 'cancelled') {
        await prisma.appointment.update({
            where: { id },
            data: { extensionPendingUntil: null },
        })
        return NextResponse.json({
            ok: false,
            mpStatus: mpStatusParam,
            endsAt: getAppointmentEffectiveEndsAt(appointment),
            extensionCount: appointment.extensionCount,
        })
    }

    if (!paymentId || paymentId === 'null') {
        return NextResponse.json(
            { error: 'Falta paymentId para confirmar la extensión' },
            { status: 400 }
        )
    }

    const result = await reconcileMercadoPagoPayment(paymentId, {
        appointmentIdHint: id,
        paymentTypeHint: 'EXTENSION',
    })

    const refreshed = await prisma.appointment.findUnique({
        where: { id },
        select: {
            startedAt: true,
            endsAt: true,
            durationMinutes: true,
            extensionCount: true,
            extensionPendingUntil: true,
        },
    })

    if (result.ok) {
        revalidatePath(`/call/${id}`)
        revalidatePath('/admin')
    }

    return NextResponse.json({
        ok: result.ok,
        mpStatus: result.mpStatus,
        alreadyProcessed: result.alreadyProcessed ?? false,
        endsAt: refreshed ? getAppointmentEffectiveEndsAt(refreshed) : null,
        extensionCount: refreshed?.extensionCount ?? appointment.extensionCount,
        extensionPendingUntil: refreshed?.extensionPendingUntil ?? null,
    })
}
