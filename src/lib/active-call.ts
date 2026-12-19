import 'server-only'
import { prisma } from '@/lib/prisma'
import { createLiveKitRoomServiceClient, getLiveKitRoomName } from '@/lib/livekit'
import { isAppointmentWithinActiveWindow } from '@/lib/pricing'

export interface ActiveCallWatchResult {
    activeCallId: string | null
    incomingCall: {
        id: string
        patientName: string
    } | null
}

/**
 * Busca si el usuario tiene una llamada actualmente en curso (IN_PROGRESS y dentro de su duración)
 * o, si es un profesional en línea (isOnline), una nueva consulta pagada asignada para entrar automáticamente.
 * Si encuentra una llamada IN_PROGRESS cuyo tiempo ya expiró, la cierra automáticamente para evitar bloqueos.
 */
export async function getActiveCallOrIncomingForProfile(
    profileId: string
): Promise<ActiveCallWatchResult> {
    const inProgressAppointments = await prisma.appointment.findMany({
        where: {
            status: 'IN_PROGRESS',
            OR: [{ patientId: profileId }, { professionalId: profileId }],
        },
        select: {
            id: true,
            startedAt: true,
            endsAt: true,
            durationMinutes: true,
            extensionPendingUntil: true,
        },
        orderBy: { startedAt: 'desc' },
    })

    for (const appt of inProgressAppointments) {
        if (appt.startedAt && !isAppointmentWithinActiveWindow(appt)) {
            const updated = await prisma.appointment.updateMany({
                where: { id: appt.id, status: 'IN_PROGRESS' },
                data: { status: 'COMPLETED', endedAt: new Date(), extensionPendingUntil: null },
            })
            if (updated.count > 0) {
                try {
                    await createLiveKitRoomServiceClient()?.deleteRoom(
                        getLiveKitRoomName(appt.id)
                    )
                } catch (error) {
                    console.error('Error cerrando sala LiveKit vencida en guard:', error)
                }
            }
            continue
        }

        return {
            activeCallId: appt.id,
            incomingCall: null,
        }
    }

    // Si es un profesional conectado en línea, verificar si recibió una consulta pagada asignada
    const proProfile = await prisma.professionalProfile.findUnique({
        where: { profileId },
        select: {
            isOnline: true,
            verificationStatus: true,
        },
    })

    if (proProfile?.isOnline && proProfile.verificationStatus === 'APPROVED') {
        const incomingPaidAppointment = await prisma.appointment.findFirst({
            where: {
                professionalId: profileId,
                patientId: { not: profileId },
                status: { in: ['ACCEPTED', 'SEARCHING'] },
                transactions: {
                    some: {
                        status: { in: ['ESCROW', 'RELEASED'] },
                    },
                },
            },
            select: {
                id: true,
                patient: {
                    select: {
                        fullName: true,
                    },
                },
            },
            orderBy: { updatedAt: 'desc' },
        })

        if (incomingPaidAppointment) {
            return {
                activeCallId: null,
                incomingCall: {
                    id: incomingPaidAppointment.id,
                    patientName: incomingPaidAppointment.patient.fullName || 'Paciente',
                },
            }
        }
    }

    return {
        activeCallId: null,
        incomingCall: null,
    }
}
