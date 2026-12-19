'use server'

import { auth } from '@clerk/nextjs/server'
import { prisma } from '@/lib/prisma'
import { createLiveKitRoomServiceClient, getLiveKitRoomName } from '@/lib/livekit'
import { revalidatePath } from 'next/cache'

export interface AppointmentActionState {
    error?: string
    success?: boolean
    appointmentId?: string
}

export async function createAppointment(
    targetProfessionalId?: string | null,
    notes?: string
): Promise<AppointmentActionState> {
    const { userId } = await auth()

    if (!userId) {
        return { error: 'Usuario no autenticado' }
    }

    try {
        const patientProfile = await prisma.profile.findUnique({
            where: { clerkId: userId },
        })

        if (!patientProfile) {
            return { error: 'Perfil de paciente no encontrado' }
        }

        // Las reservas con profesional elegido quedan pendientes de pago.
        let verifiedProfessionalId: string | null = null
        if (targetProfessionalId) {
            if (targetProfessionalId === patientProfile.id) {
                return { error: 'No puedes reservar una consulta contigo mismo' }
            }

            const proProfile = await prisma.profile.findUnique({
                where: { id: targetProfessionalId },
                include: { professionalProfile: true },
            })

            if (
                !proProfile ||
                proProfile.role !== 'PROFESSIONAL' ||
                !proProfile.professionalProfile ||
                proProfile.professionalProfile.verificationStatus !== 'APPROVED'
            ) {
                return { error: 'El profesional seleccionado ya no está disponible' }
            }

            verifiedProfessionalId = proProfile.id
        }

        const appointment = await prisma.appointment.create({
            data: {
                patientId: patientProfile.id,
                professionalId: verifiedProfessionalId,
                status: verifiedProfessionalId ? 'PENDING_PAYMENT' : 'SEARCHING',
                durationMinutes: 30,
                scheduledAt: verifiedProfessionalId ? null : new Date(),
            },
        })

        // Generar URL de sala dinámica
        const roomUrl = `/call/${appointment.id}`
        await prisma.appointment.update({
            where: { id: appointment.id },
            data: { roomUrl },
        })

        revalidatePath('/dashboard')
        revalidatePath('/appointments')
        revalidatePath('/professionals')

        return { success: true, appointmentId: appointment.id }
    } catch (error) {
        console.error('Error al crear la cita:', error)
        return { error: 'Error al solicitar la consulta. Inténtalo nuevamente.' }
    }
}

export async function acceptAppointment(
    appointmentId: string
): Promise<AppointmentActionState> {
    const { userId } = await auth()

    if (!userId) {
        return { error: 'Usuario no autenticado' }
    }

    try {
        const professionalProfile = await prisma.profile.findUnique({
            where: { clerkId: userId },
            include: { professionalProfile: true },
        })

        if (
            !professionalProfile ||
            professionalProfile.role !== 'PROFESSIONAL' ||
            professionalProfile.professionalProfile?.verificationStatus !== 'APPROVED'
        ) {
            return { error: 'Solo un profesional verificado puede aceptar consultas' }
        }

        const appointment = await prisma.appointment.findUnique({
            where: { id: appointmentId },
        })

        if (!appointment) {
            return { error: 'Cita no encontrada' }
        }

        if (appointment.patientId === professionalProfile.id) {
            return { error: 'No puedes aceptar tu propia consulta' }
        }

        if (appointment.status !== 'SEARCHING') {
            return { error: 'La cita todavía no está disponible para ser aceptada' }
        }

        if (appointment.professionalId && appointment.professionalId !== professionalProfile.id) {
            return { error: 'La cita está asignada a otro profesional' }
        }

        const roomUrl = appointment.roomUrl || `/call/${appointment.id}`

        const result = await prisma.appointment.updateMany({
            where: {
                id: appointmentId,
                patientId: { not: professionalProfile.id },
                status: 'SEARCHING',
                OR: [
                    { professionalId: null },
                    { professionalId: professionalProfile.id },
                ],
            },
            data: {
                professionalId: professionalProfile.id,
                status: 'ACCEPTED',
                roomUrl,
            },
        })

        if (result.count === 0) {
            return { error: 'La cita ya no está disponible para ser aceptada' }
        }

        revalidatePath('/dashboard')
        revalidatePath('/appointments')

        return { success: true, appointmentId }
    } catch (error) {
        console.error('Error al aceptar cita:', error)
        return { error: 'No se pudo aceptar la cita' }
    }
}

export async function startAppointmentSession(
    appointmentId: string
): Promise<AppointmentActionState> {
    const { userId } = await auth()

    if (!userId) {
        return { error: 'Usuario no autenticado' }
    }

    try {
        const profile = await prisma.profile.findUnique({
            where: { clerkId: userId },
            select: { id: true },
        })

        if (!profile) {
            return { error: 'Perfil no encontrado' }
        }

        const appointment = await prisma.appointment.findUnique({
            where: { id: appointmentId },
            select: {
                patientId: true,
                professionalId: true,
                status: true,
                startedAt: true,
                endsAt: true,
                durationMinutes: true,
            },
        })

        if (!appointment) {
            return { error: 'Cita no encontrada' }
        }

        if (appointment.patientId !== profile.id && appointment.professionalId !== profile.id) {
            return { error: 'No tienes permiso para iniciar esta sesión' }
        }

        if (appointment.patientId === appointment.professionalId) {
            return { error: 'Una persona no puede participar en ambos lados de la consulta' }
        }

        if (appointment.status === 'IN_PROGRESS') {
            if (!appointment.endsAt && appointment.startedAt) {
                await prisma.appointment.update({
                    where: { id: appointmentId },
                    data: {
                        endsAt: new Date(
                            appointment.startedAt.getTime() + appointment.durationMinutes * 60_000
                        ),
                    },
                })
            }
            return { success: true, appointmentId }
        }

        const canStart =
            appointment.status === 'ACCEPTED' ||
            (appointment.status === 'SEARCHING' && appointment.professionalId !== null)

        if (!canStart) {
            return { error: 'La cita debe estar confirmada antes de iniciar la sesión' }
        }

        const now = new Date()
        const initialEndsAt = new Date(now.getTime() + appointment.durationMinutes * 60_000)

        const result = await prisma.appointment.updateMany({
            where: {
                id: appointmentId,
                status: { in: ['ACCEPTED', 'SEARCHING'] },
                professionalId: { not: null },
                OR: [
                    { patientId: profile.id },
                    { professionalId: profile.id },
                ],
            },
            data: {
                status: 'IN_PROGRESS',
                startedAt: now,
                endsAt: initialEndsAt,
            },
        })

        if (result.count === 0) {
            const currentAppointment = await prisma.appointment.findUnique({
                where: { id: appointmentId },
                select: { status: true },
            })

            if (currentAppointment?.status !== 'IN_PROGRESS') {
                return { error: 'La cita ya no está disponible para iniciar' }
            }
        }

        revalidatePath('/dashboard')
        revalidatePath('/appointments')
        revalidatePath(`/call/${appointmentId}`)

        return { success: true, appointmentId }
    } catch (error) {
        console.error('Error al iniciar sesión:', error)
        return { error: 'No se pudo iniciar la sesión' }
    }
}

export async function completeAppointment(
    appointmentId: string
): Promise<AppointmentActionState> {
    const { userId } = await auth()

    if (!userId) {
        return { error: 'Usuario no autenticado' }
    }

    try {
        const profile = await prisma.profile.findUnique({
            where: { clerkId: userId },
            select: { id: true },
        })

        if (!profile) {
            return { error: 'Perfil no encontrado' }
        }

        const appointment = await prisma.appointment.findUnique({
            where: { id: appointmentId },
            select: { patientId: true, professionalId: true, status: true },
        })

        if (!appointment) {
            return { error: 'Cita no encontrada' }
        }

        if (appointment.patientId === appointment.professionalId) {
            return { error: 'Una persona no puede participar en ambos lados de la consulta' }
        }

        if (appointment.status !== 'IN_PROGRESS') {
            return { error: 'Solo se puede finalizar una sesión en curso' }
        }

        const result = await prisma.appointment.updateMany({
            where: {
                id: appointmentId,
                status: 'IN_PROGRESS',
                OR: [
                    { patientId: profile.id },
                    { professionalId: profile.id },
                ],
            },
            data: {
                status: 'COMPLETED',
                endedAt: new Date(),
                extensionPendingUntil: null,
            },
        })

        if (result.count === 0) {
            return { error: 'No tienes permiso para finalizar esta cita o ya fue finalizada' }
        }

        try {
            const roomService = createLiveKitRoomServiceClient()
            if (roomService) {
                await roomService.deleteRoom(getLiveKitRoomName(appointmentId))
            } else {
                console.error('La cita finalizó, pero faltan credenciales para cerrar la sala LiveKit')
            }
        } catch (error) {
            console.error('La cita finalizó, pero no se pudo cerrar la sala LiveKit:', error)
        }

        revalidatePath('/dashboard')
        revalidatePath('/appointments')

        return { success: true, appointmentId }
    } catch (error) {
        console.error('Error al completar cita:', error)
        return { error: 'No se pudo finalizar la cita' }
    }
}

export async function cancelAppointment(
    appointmentId: string
): Promise<AppointmentActionState> {
    const { userId } = await auth()

    if (!userId) {
        return { error: 'Usuario no autenticado' }
    }

    try {
        const profile = await prisma.profile.findUnique({
            where: { clerkId: userId },
            select: { id: true },
        })

        if (!profile) {
            return { error: 'Perfil no encontrado' }
        }

        const appointment = await prisma.appointment.findFirst({
            where: {
                id: appointmentId,
                status: { in: ['PENDING_PAYMENT', 'SEARCHING', 'ACCEPTED'] },
                OR: [
                    { patientId: profile.id },
                    { professionalId: profile.id },
                ],
            },
            select: { id: true },
        })

        if (!appointment) {
            return { error: 'No tienes permiso para cancelar esta cita o ya no se puede cancelar' }
        }

        const result = await prisma.appointment.updateMany({
            where: {
                id: appointmentId,
                status: { in: ['PENDING_PAYMENT', 'SEARCHING', 'ACCEPTED'] },
                OR: [
                    { patientId: profile.id },
                    { professionalId: profile.id },
                ],
            },
            data: {
                status: 'CANCELLED',
                endedAt: new Date(),
            },
        })

        if (result.count === 0) {
            return { error: 'La cita ya no se puede cancelar' }
        }

        revalidatePath('/dashboard')
        revalidatePath('/appointments')

        return { success: true, appointmentId }
    } catch (error) {
        console.error('Error al cancelar cita:', error)
        return { error: 'No se pudo cancelar la cita' }
    }
}
