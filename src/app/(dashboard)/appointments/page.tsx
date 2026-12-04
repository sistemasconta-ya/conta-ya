import { auth } from '@clerk/nextjs/server'
import { redirect } from 'next/navigation'
import { prisma } from '@/lib/prisma'
import { reconcileMercadoPagoPayment } from '@/lib/mercadopago'
import { resolveSessionPrice } from '@/lib/pricing'
import { getPlatformPricingConfig } from '@/lib/pricing-server'
import AppointmentsClient from './appointments-client'

interface AppointmentsPageProps {
    searchParams: Promise<{
        mp_status?: string | string[]
        appointmentId?: string | string[]
        payment_id?: string | string[]
        collection_id?: string | string[]
    }>
}

export default async function AppointmentsPage({
    searchParams,
}: AppointmentsPageProps) {
    const { userId } = await auth()

    if (!userId) {
        redirect('/sign-in')
    }

    const params = await searchParams
    const pick = (val: string | string[] | undefined) => (Array.isArray(val) ? val[0] : val)
    const mpStatus = pick(params.mp_status) ?? null
    const appointmentIdHint = pick(params.appointmentId) ?? null
    const returnedPaymentId = pick(params.payment_id) ?? pick(params.collection_id) ?? null

    if (returnedPaymentId && returnedPaymentId !== 'null') {
        await reconcileMercadoPagoPayment(returnedPaymentId, {
            appointmentIdHint,
        })
    }

    const profile = await prisma.profile.findUnique({
        where: { clerkId: userId },
        include: {
            professionalProfile: {
                select: { verificationStatus: true },
            },
        },
    })

    if (!profile) {
        redirect('/sign-in')
    }

    const isProfessional = profile.role === 'PROFESSIONAL'

    // Consultar citas reales desde PostgreSQL mediante Prisma (incluyendo consultas solicitadas por profesionales)
    const appointments = await prisma.appointment.findMany({
        where: isProfessional
            ? {
                  OR: [
                      { patientId: profile.id },
                      { professionalId: profile.id },
                      ...(profile.professionalProfile?.verificationStatus === 'APPROVED'
                          ? [{ status: 'SEARCHING' as const, professionalId: null, patientId: { not: profile.id } }]
                          : []),
                  ],
              }
            : {
                  patientId: profile.id,
              },
        include: {
            patient: {
                select: {
                    id: true,
                    fullName: true,
                    email: true,
                    phone: true,
                },
            },
            professional: {
                select: {
                    id: true,
                    fullName: true,
                    email: true,
                    professionalProfile: {
                        select: {
                            specialty: true,
                            hourlyRate: true,
                            usesGlobalRate: true,
                            licenseNumber: true,
                        },
                    },
                },
            },
        },
        orderBy: {
            createdAt: 'desc',
        },
    })

    const pricingConfig = await getPlatformPricingConfig()

    const appointmentItems = appointments.map((appointment) => ({
        ...appointment,
        professional: appointment.professional
            ? {
                  ...appointment.professional,
                  professionalProfile: appointment.professional.professionalProfile
                      ? {
                            ...appointment.professional.professionalProfile,
                            hourlyRate: resolveSessionPrice(
                                appointment.professional.professionalProfile.hourlyRate,
                                {
                                    usesGlobalRate:
                                        appointment.professional.professionalProfile.usesGlobalRate,
                                    globalRate: pricingConfig.defaultSessionRate,
                                }
                            ),
                        }
                      : null,
              }
            : null,
    }))

    return (
        <main className="p-4 sm:p-8 md:p-12 max-w-5xl mx-auto space-y-6 bg-slate-50 text-slate-900 font-sans">
            <div className="border-b border-slate-200 pb-4">
                <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                    {isProfessional ? 'Gestión de Consultas y Pacientes' : 'Mis Consultas Agendadas'}
                </h1>
                <p className="text-xs text-slate-500 mt-1">
                    {isProfessional
                        ? 'Administra tus sesiones, acepta solicitudes entrantes e ingresa a tus salas virtuales.'
                        : 'Visualiza el estado de tus consultas solicitadas y conéctate con tus especialistas en tiempo real.'}
                </p>
            </div>

            <AppointmentsClient
                appointments={appointmentItems}
                isProfessional={isProfessional}
                currentProfileId={profile.id}
                mpStatus={mpStatus}
            />
        </main>
    )
}
