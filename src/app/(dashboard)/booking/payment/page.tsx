import { auth } from '@clerk/nextjs/server'
import { redirect } from 'next/navigation'
import { prisma } from '@/lib/prisma'
import { resolveSessionPrice } from '@/lib/pricing'
import { getPlatformPricingConfig } from '@/lib/pricing-server'
import BookingPaymentClient from './payment-client'

interface BookingPaymentPageProps {
    searchParams: Promise<{
        appointmentId?: string | string[]
        mp_status?: string | string[]
    }>
}

export default async function BookingPaymentPage({
    searchParams,
}: BookingPaymentPageProps) {
    const { userId } = await auth()

    if (!userId) {
        redirect('/sign-in')
    }

    const { appointmentId: appointmentIdParam, mp_status: mpStatusParam } = await searchParams
    const appointmentId = Array.isArray(appointmentIdParam)
        ? appointmentIdParam[0]
        : appointmentIdParam
    const mpStatus = Array.isArray(mpStatusParam) ? mpStatusParam[0] : mpStatusParam

    if (!appointmentId) {
        redirect('/professionals')
    }

    const patient = await prisma.profile.findUnique({
        where: { clerkId: userId },
        select: { id: true },
    })

    if (!patient) {
        redirect('/sign-in')
    }

    const appointment = await prisma.appointment.findFirst({
        where: {
            id: appointmentId,
            patientId: patient.id,
            professionalId: { not: null },
        },
        include: {
            professional: {
                select: {
                    id: true,
                    fullName: true,
                    avatarUrl: true,
                    professionalProfile: {
                        select: {
                            specialty: true,
                            hourlyRate: true,
                            usesGlobalRate: true,
                            isOnline: true,
                            mpAccessToken: true,
                        },
                    },
                },
            },
        },
    })

    if (!appointment) {
        redirect('/professionals')
    }

    if (appointment.status !== 'PENDING_PAYMENT') {
        if (['SEARCHING', 'ACCEPTED', 'IN_PROGRESS', 'COMPLETED'].includes(appointment.status)) {
            redirect(`/appointments?mp_status=success&appointmentId=${appointment.id}`)
        }
        redirect('/professionals')
    }

    const professional = appointment.professional
    const professionalDetails = professional?.professionalProfile

    if (!professional || !professionalDetails) {
        redirect('/professionals')
    }

    const pricingConfig = await getPlatformPricingConfig()
    const sessionPrice = resolveSessionPrice(professionalDetails.hourlyRate, {
        usesGlobalRate: professionalDetails.usesGlobalRate,
        globalRate: pricingConfig.defaultSessionRate,
    })
    const isMpReady = Boolean(professionalDetails.mpAccessToken)

    return (
        <BookingPaymentClient
            appointmentId={appointment.id}
            durationMinutes={appointment.durationMinutes}
            mpStatus={mpStatus ?? null}
            isMpReady={isMpReady}
            professional={{
                fullName: professional.fullName,
                avatarUrl: professional.avatarUrl,
                specialty: professionalDetails.specialty,
                hourlyRate: sessionPrice,
                isOnline: professionalDetails.isOnline,
            }}
        />
    )
}
