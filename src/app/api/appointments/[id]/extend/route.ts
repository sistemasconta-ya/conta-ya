import { auth } from '@clerk/nextjs/server'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import {
    ensureValidProfessionalMpToken,
    getEffectiveBrowserUrl,
    getMercadoPagoConfig,
} from '@/lib/mercadopago'
import {
    calculateMarketplaceSplit,
    EXTENSION_DURATION_MINUTES,
    EXTENSION_GRACE_MINUTES,
    resolveExtensionPrice,
    resolveSessionPrice,
} from '@/lib/pricing'
import { getPlatformPricingConfig } from '@/lib/pricing-server'

export async function POST(
    request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    const { userId } = await auth()
    if (!userId) {
        return NextResponse.json({ error: 'No autenticado' }, { status: 401 })
    }

    try {
        const { id } = await params
        const requester = await prisma.profile.findUnique({
            where: { clerkId: userId },
            select: { id: true, email: true, fullName: true },
        })

        if (!requester) {
            return NextResponse.json({ error: 'Perfil no encontrado' }, { status: 404 })
        }

        const appointment = await prisma.appointment.findUnique({
            where: { id },
            include: {
                professional: {
                    include: {
                        professionalProfile: true,
                    },
                },
            },
        })

        if (
            !appointment ||
            appointment.patientId !== requester.id ||
            !appointment.professional ||
            !appointment.professional.professionalProfile
        ) {
            return NextResponse.json(
                { error: 'Solo el consultante de la sesión puede solicitar una extensión.' },
                { status: 403 }
            )
        }

        if (appointment.status !== 'IN_PROGRESS') {
            return NextResponse.json(
                { error: 'La consulta debe estar en curso para extenderse.' },
                { status: 409 }
            )
        }

        if (
            appointment.patientId === appointment.professionalId ||
            requester.id === appointment.professional.id
        ) {
            return NextResponse.json(
                { error: 'No podés abonarte una extensión a vos mismo.' },
                { status: 400 }
            )
        }

        const proProfile = appointment.professional.professionalProfile
        const validMpAccessToken = await ensureValidProfessionalMpToken(proProfile)

        if (!validMpAccessToken) {
            return NextResponse.json(
                { error: 'El profesional no tiene vinculada su cuenta de Mercado Pago.' },
                { status: 400 }
            )
        }

        const pricingConfig = await getPlatformPricingConfig()
        const baseSessionPrice = resolveSessionPrice(proProfile.hourlyRate, {
            usesGlobalRate: proProfile.usesGlobalRate,
            globalRate: pricingConfig.defaultSessionRate,
        })
        const extensionAmount = resolveExtensionPrice(baseSessionPrice)
        const { marketplaceFee, professionalGrossPayout } = calculateMarketplaceSplit(
            extensionAmount,
            pricingConfig.platformFeePercentage
        )

        const extensionPendingUntil = new Date(Date.now() + EXTENSION_GRACE_MINUTES * 60_000)

        // Activar ventana de gracia de 3 minutos + crear transacción EXTENSION en estado PENDING
        const pendingTx = await prisma.$transaction(async (tx) => {
            await tx.appointment.update({
                where: { id: appointment.id },
                data: { extensionPendingUntil },
            })

            return tx.transaction.create({
                data: {
                    appointmentId: appointment.id,
                    type: 'EXTENSION',
                    amountTotal: extensionAmount,
                    platformFee: marketplaceFee,
                    professionalPayout: professionalGrossPayout,
                    status: 'PENDING',
                    provider: 'MERCADOPAGO',
                },
            })
        })

        const { appUrl } = getMercadoPagoConfig()
        const browserUrl = getEffectiveBrowserUrl(request.url)

        const preferencePayload = {
            items: [
                {
                    id: pendingTx.id,
                    title: `Extensión Conta YA! (hasta ${EXTENSION_DURATION_MINUTES} min) - ${proProfile.specialty}`,
                    description: `Extensión de sesión virtual en curso (hasta ${EXTENSION_DURATION_MINUTES} minutos)`,
                    quantity: 1,
                    unit_price: extensionAmount,
                    currency_id: 'ARS',
                },
            ],
            // 30% exacto para Conta YA!
            marketplace_fee: marketplaceFee,
            payer: {
                email: requester.email,
                name: requester.fullName,
            },
            back_urls: {
                success: `${browserUrl}/call/${appointment.id}/extension-complete`,
                pending: `${browserUrl}/call/${appointment.id}/extension-complete`,
                failure: `${browserUrl}/call/${appointment.id}/extension-complete?mp_status=failure`,
            },
            ...(browserUrl.startsWith('https://') ? { auto_return: 'approved' } : {}),
            external_reference: `ext:${appointment.id}:${pendingTx.id}`,
            metadata: {
                appointment_id: appointment.id,
                payment_type: 'EXTENSION',
                transaction_id: pendingTx.id,
            },
            notification_url: `${appUrl}/api/webhooks/mercadopago`,
            statement_descriptor: 'CONTA YA!',
        }

        const mpResponse = await fetch('https://api.mercadopago.com/checkout/preferences', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${validMpAccessToken}`,
            },
            body: JSON.stringify(preferencePayload),
        })

        if (!mpResponse.ok) {
            const errText = await mpResponse.text()
            console.error('Error creando preferencia de extensión en MP:', mpResponse.status, errText)
            await prisma.$transaction([
                prisma.transaction.update({
                    where: { id: pendingTx.id },
                    data: { status: 'FAILED' },
                }),
                prisma.appointment.update({
                    where: { id: appointment.id },
                    data: { extensionPendingUntil: null },
                }),
            ])
            return NextResponse.json(
                { error: 'No se pudo iniciar el pago de extensión con Mercado Pago.' },
                { status: 502 }
            )
        }

        const preferenceData = await mpResponse.json()

        await prisma.transaction.update({
            where: { id: pendingTx.id },
            data: { gatewayPaymentId: preferenceData.id },
        })

        return NextResponse.json({
            preferenceId: preferenceData.id,
            initPoint: preferenceData.init_point,
            sandboxInitPoint: preferenceData.sandbox_init_point,
            extensionAmount,
            extensionPendingUntil: extensionPendingUntil.toISOString(),
        })
    } catch (error) {
        console.error('Error en POST /api/appointments/[id]/extend:', error)
        return NextResponse.json(
            { error: 'No se pudo preparar la extensión de la sesión.' },
            { status: 500 }
        )
    }
}

export async function DELETE(
    _request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    const { userId } = await auth()
    if (!userId) {
        return NextResponse.json({ error: 'No autenticado' }, { status: 401 })
    }

    const { id } = await params
    const requester = await prisma.profile.findUnique({
        where: { clerkId: userId },
        select: { id: true },
    })

    if (!requester) {
        return NextResponse.json({ error: 'Perfil no encontrado' }, { status: 404 })
    }

    await prisma.appointment.updateMany({
        where: {
            id,
            patientId: requester.id,
        },
        data: { extensionPendingUntil: null },
    })

    return NextResponse.json({ ok: true })
}
