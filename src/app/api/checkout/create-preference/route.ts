import { auth } from '@clerk/nextjs/server'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import {
    ensureValidProfessionalMpToken,
    getEffectiveBrowserUrl,
    getMercadoPagoConfig,
} from '@/lib/mercadopago'
import { calculateMarketplaceSplit, resolveSessionPrice } from '@/lib/pricing'
import { getPlatformPricingConfig } from '@/lib/pricing-server'

export async function POST(request: Request) {
    const { userId } = await auth()

    if (!userId) {
        return NextResponse.json({ error: 'No autenticado' }, { status: 401 })
    }

    try {
        const body = await request.json().catch(() => ({}))
        const { appointmentId } = body

        if (!appointmentId) {
            return NextResponse.json({ error: 'Falta appointmentId' }, { status: 400 })
        }

        const patient = await prisma.profile.findUnique({
            where: { clerkId: userId },
            select: { id: true, email: true, fullName: true },
        })

        if (!patient) {
            return NextResponse.json({ error: 'Perfil de paciente no encontrado' }, { status: 404 })
        }

        const appointment = await prisma.appointment.findFirst({
            where: {
                id: appointmentId,
                patientId: patient.id,
                status: 'PENDING_PAYMENT',
            },
            include: {
                professional: {
                    include: {
                        professionalProfile: true,
                    },
                },
            },
        })

        if (!appointment || !appointment.professional || !appointment.professional.professionalProfile) {
            return NextResponse.json(
                { error: 'Consulta no encontrada o sin profesional asignado' },
                { status: 404 }
            )
        }

        const proProfile = appointment.professional.professionalProfile

        if (
            appointment.patientId === appointment.professionalId ||
            patient.id === appointment.professional.id
        ) {
            return NextResponse.json(
                { error: 'No podés pagar o agendar una consulta contigo mismo.' },
                { status: 400 }
            )
        }

        const validMpAccessToken = await ensureValidProfessionalMpToken(proProfile)

        if (!validMpAccessToken) {
            return NextResponse.json(
                {
                    error: 'El profesional seleccionado aún no ha vinculado su cuenta de Mercado Pago para recibir cobros directos.',
                },
                { status: 400 }
            )
        }

        const pricingConfig = await getPlatformPricingConfig()
        const totalAmount = resolveSessionPrice(proProfile.hourlyRate, {
            usesGlobalRate: proProfile.usesGlobalRate,
            globalRate: pricingConfig.defaultSessionRate,
        })
        if (!Number.isFinite(totalAmount) || totalAmount <= 0) {
            return NextResponse.json(
                { error: 'La tarifa de la consulta no es válida' },
                { status: 400 }
            )
        }

        const { appUrl } = getMercadoPagoConfig()
        const browserUrl = getEffectiveBrowserUrl(request.url)
        const { marketplaceFee, professionalGrossPayout } = calculateMarketplaceSplit(
            totalAmount,
            pricingConfig.platformFeePercentage
        )

        const preferencePayload = {
            items: [
                {
                    id: appointment.id,
                    title: `Consulta Conta YA! - ${proProfile.specialty}`,
                    description: `Sesión virtual de ${appointment.durationMinutes} minutos`,
                    quantity: 1,
                    unit_price: totalAmount,
                    currency_id: 'ARS',
                },
            ],
            // 30% para Conta YA!; Mercado Pago descuenta su comisión de procesamiento del 70% del vendedor (profesional)
            marketplace_fee: marketplaceFee,
            payer: {
                email: patient.email,
                name: patient.fullName,
            },
            back_urls: {
                success: `${browserUrl}/call/${appointment.id}?mp_status=success`,
                pending: `${browserUrl}/call/${appointment.id}?mp_status=pending`,
                failure: `${browserUrl}/booking/payment?mp_status=failure&appointmentId=${appointment.id}`,
            },
            ...(browserUrl.startsWith('https://') ? { auto_return: 'approved' } : {}),
            external_reference: appointment.id,
            metadata: {
                appointment_id: appointment.id,
                payment_type: 'INITIAL',
            },
            notification_url: `${appUrl}/api/webhooks/mercadopago`,
            statement_descriptor: 'CONTA YA!',
        }

        // Se crea la preferencia en nombre del vendedor (profesional) usando su Access Token obtenido vía OAuth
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
            console.error('Error creando preferencia en Mercado Pago:', mpResponse.status, errText)
            return NextResponse.json(
                { error: 'Error al conectar con la pasarela de pagos de Mercado Pago' },
                { status: 502 }
            )
        }

        const preferenceData = await mpResponse.json()

        // Crear o actualizar registro de transacción INITIAL en estado PENDING
        const existingInitialTx = await prisma.transaction.findFirst({
            where: {
                appointmentId: appointment.id,
                type: 'INITIAL',
                status: 'PENDING',
            },
            select: { id: true },
        })

        if (existingInitialTx) {
            await prisma.transaction.update({
                where: { id: existingInitialTx.id },
                data: {
                    amountTotal: totalAmount,
                    platformFee: marketplaceFee,
                    professionalPayout: professionalGrossPayout,
                    status: 'PENDING',
                    provider: 'MERCADOPAGO',
                    gatewayPaymentId: preferenceData.id,
                },
            })
        } else {
            await prisma.transaction.create({
                data: {
                    appointmentId: appointment.id,
                    type: 'INITIAL',
                    amountTotal: totalAmount,
                    platformFee: marketplaceFee,
                    professionalPayout: professionalGrossPayout,
                    status: 'PENDING',
                    provider: 'MERCADOPAGO',
                    gatewayPaymentId: preferenceData.id,
                },
            })
        }

        return NextResponse.json({
            preferenceId: preferenceData.id,
            initPoint: preferenceData.init_point,
            sandboxInitPoint: preferenceData.sandbox_init_point,
        })
    } catch (err) {
        console.error('Excepción al crear preferencia de Mercado Pago:', err)
        return NextResponse.json({ error: 'Error interno al procesar el pago' }, { status: 500 })
    }
}
