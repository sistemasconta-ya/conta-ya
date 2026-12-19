import { auth } from '@clerk/nextjs/server'
import { redirect, notFound } from 'next/navigation'
import { prisma } from '@/lib/prisma'
import { reconcileMercadoPagoPayment } from '@/lib/mercadopago'
import {
    getAppointmentEffectiveEndsAt,
    resolveExtensionPrice,
    resolveSessionPrice,
} from '@/lib/pricing'
import { getPlatformPricingConfig } from '@/lib/pricing-server'
import CallClient from './call-client'
import PaymentVerificationWaiter from './payment-waiter'
import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'

export const dynamic = 'force-dynamic'

interface CallPageProps {
    params: Promise<{ id: string }>
    searchParams: Promise<{
        mp_status?: string | string[]
        payment_id?: string | string[]
        collection_id?: string | string[]
    }>
}

export default async function CallPage({ params, searchParams }: CallPageProps) {
    const { userId } = await auth()

    if (!userId) {
        redirect('/sign-in')
    }

    const { id } = await params
    const query = await searchParams
    const pick = (val: string | string[] | undefined) => (Array.isArray(val) ? val[0] : val)
    const mpStatus = pick(query.mp_status) ?? null
    const returnedPaymentId = pick(query.payment_id) ?? pick(query.collection_id) ?? null

    const profile = await prisma.profile.findUnique({
        where: { clerkId: userId },
    })

    if (!profile) {
        redirect('/sign-in')
    }

    let appointment = await prisma.appointment.findUnique({
        where: { id },
        include: {
            patient: true,
            professional: {
                include: {
                    professionalProfile: true,
                },
            },
        },
    })

    if (!appointment) {
        notFound()
    }

    // Verificar si el usuario tiene permiso para unirse a esta sesión
    const isPatient = appointment.patientId === profile.id
    const isProfessional = appointment.professionalId === profile.id

    if (
        appointment.patientId === appointment.professionalId ||
        (!isPatient && !isProfessional)
    ) {
        return (
            <div className="min-h-[70vh] flex flex-col items-center justify-center p-6 text-center">
                <h1 className="text-xl font-bold text-slate-800 mb-2">Acceso No Autorizado</h1>
                <p className="text-sm text-slate-500 mb-6">
                    No tienes permiso para unirte a esta consulta médica.
                </p>
                <Link
                    href="/dashboard"
                    className="inline-flex items-center gap-2 text-sm bg-emerald-900 text-white px-4 py-2 rounded-xl"
                >
                    <ArrowLeft className="w-4 h-4" /> Volver al Dashboard
                </Link>
            </div>
        )
    }

    // Reconciliación inmediata si viene de Checkout Pro con payment_id / collection_id
    if (appointment.status === 'PENDING_PAYMENT' && returnedPaymentId && returnedPaymentId !== 'null') {
        await reconcileMercadoPagoPayment(returnedPaymentId, { appointmentIdHint: id })
        const refreshed = await prisma.appointment.findUnique({
            where: { id },
            include: {
                patient: true,
                professional: {
                    include: {
                        professionalProfile: true,
                    },
                },
            },
        })
        if (refreshed) {
            appointment = refreshed
        }
    }

    if (appointment.status === 'PENDING_PAYMENT') {
        if (isPatient && (mpStatus === 'success' || mpStatus === 'pending' || Boolean(returnedPaymentId))) {
            return (
                <PaymentVerificationWaiter
                    appointmentId={appointment.id}
                    paymentId={returnedPaymentId}
                    mpStatus={mpStatus}
                />
            )
        }
        if (isPatient) {
            redirect(`/booking/payment?appointmentId=${appointment.id}`)
        }
        redirect('/appointments')
    }

    const canEnterRoom =
        appointment.status === 'ACCEPTED' ||
        appointment.status === 'IN_PROGRESS' ||
        (appointment.status === 'SEARCHING' && appointment.professionalId !== null)

    if (!canEnterRoom) {
        redirect('/appointments')
    }

    const pricingConfig = await getPlatformPricingConfig()
    const baseSessionPrice = resolveSessionPrice(
        appointment.professional?.professionalProfile?.hourlyRate,
        {
            usesGlobalRate: appointment.professional?.professionalProfile?.usesGlobalRate,
            globalRate: pricingConfig.defaultSessionRate,
        }
    )
    const extensionPrice = resolveExtensionPrice(baseSessionPrice)
    const effectiveEndsAt = getAppointmentEffectiveEndsAt(appointment)

    const serializedAppointment = {
        id: appointment.id,
        status: appointment.status,
        startedAt: appointment.startedAt ? appointment.startedAt.toISOString() : null,
        endsAt: effectiveEndsAt ? effectiveEndsAt.toISOString() : null,
        durationMinutes: appointment.durationMinutes,
        extensionCount: appointment.extensionCount,
        extensionPendingUntil: appointment.extensionPendingUntil
            ? appointment.extensionPendingUntil.toISOString()
            : null,
        patient: {
            id: appointment.patient.id,
            fullName: appointment.patient.fullName,
            email: appointment.patient.email,
            avatarUrl: appointment.patient.avatarUrl,
        },
        professional: appointment.professional
            ? {
                  id: appointment.professional.id,
                  fullName: appointment.professional.fullName,
                  email: appointment.professional.email,
                  professionalProfile: appointment.professional.professionalProfile
                      ? {
                            specialty: appointment.professional.professionalProfile.specialty,
                            licenseNumber:
                                appointment.professional.professionalProfile.licenseNumber,
                        }
                      : null,
              }
            : null,
    }

    return (
        <CallClient
            appointment={serializedAppointment}
            isProfessional={isProfessional}
            extensionPrice={extensionPrice}
        />
    )
}
