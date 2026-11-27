import { auth } from '@clerk/nextjs/server'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getMercadoPagoConfig } from '@/lib/mercadopago'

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

        if (!proProfile.mpAccessToken) {
            return NextResponse.json(
                {
                    error: 'El profesional seleccionado aún no ha vinculado su cuenta de Mercado Pago para recibir cobros directos.',
                },
                { status: 400 }
            )
        }

        const { appUrl } = getMercadoPagoConfig()
        const totalAmount = Number(proProfile.hourlyRate)
        const marketplaceFee = Math.round(totalAmount * 0.3 * 100) / 100 // 30% Conta YA!
        const proPayout = Math.round((totalAmount - marketplaceFee) * 100) / 100 // 70% Profesional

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
            marketplace_fee: marketplaceFee,
            payer: {
                email: patient.email,
                name: patient.fullName,
            },
            back_urls: {
                success: `${appUrl}/appointments?mp_status=success&appointmentId=${appointment.id}`,
                pending: `${appUrl}/appointments?mp_status=pending&appointmentId=${appointment.id}`,
                failure: `${appUrl}/booking/payment?mp_status=failure&appointmentId=${appointment.id}`,
            },
            auto_return: 'approved',
            external_reference: appointment.id,
            notification_url: `${appUrl}/api/webhooks/mercadopago`,
            statement_descriptor: 'CONTA YA!',
        }

        // Se crea la preferencia en nombre del vendedor (profesional) usando su Access Token obtenido vía OAuth
        const mpResponse = await fetch('https://api.mercadopago.com/checkout/preferences', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${proProfile.mpAccessToken}`,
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

        // Crear o actualizar registro de transacción en estado PENDING
        await prisma.transaction.upsert({
            where: { appointmentId: appointment.id },
            update: {
                amountTotal: totalAmount,
                platformFee: marketplaceFee,
                professionalPayout: proPayout,
                status: 'PENDING',
                provider: 'MERCADOPAGO',
                gatewayPaymentId: preferenceData.id,
            },
            create: {
                appointmentId: appointment.id,
                amountTotal: totalAmount,
                platformFee: marketplaceFee,
                professionalPayout: proPayout,
                status: 'PENDING',
                provider: 'MERCADOPAGO',
                gatewayPaymentId: preferenceData.id,
            },
        })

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
