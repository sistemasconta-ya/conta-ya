import { auth } from '@clerk/nextjs/server'
import { AccessToken } from 'livekit-server-sdk'
import { NextResponse } from 'next/server'
import { createLiveKitRoomServiceClient, getLiveKitRoomName } from '@/lib/livekit'
import { prisma } from '@/lib/prisma'

export const runtime = 'nodejs'

export async function POST(
    _request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    const { userId } = await auth()

    if (!userId) {
        return NextResponse.json({ error: 'Usuario no autenticado' }, { status: 401 })
    }

    const serverUrl = process.env.LIVEKIT_URL
    const apiKey = process.env.LIVEKIT_API_KEY
    const apiSecret = process.env.LIVEKIT_API_SECRET

    if (!serverUrl || !apiKey || !apiSecret) {
        console.error('Faltan variables de entorno para LiveKit')
        return NextResponse.json(
            { error: 'El servicio de videollamadas no está configurado' },
            { status: 503 }
        )
    }

    try {
        const { id } = await params
        const profile = await prisma.profile.findUnique({
            where: { clerkId: userId },
            select: { id: true, fullName: true },
        })

        if (!profile) {
            return NextResponse.json({ error: 'Perfil no encontrado' }, { status: 404 })
        }

        const appointment = await prisma.appointment.findUnique({
            where: { id },
            select: {
                patientId: true,
                professionalId: true,
                status: true,
                startedAt: true,
                durationMinutes: true,
            },
        })

        if (
            !appointment ||
            appointment.patientId === appointment.professionalId ||
            (appointment.patientId !== profile.id && appointment.professionalId !== profile.id) ||
            appointment.status !== 'IN_PROGRESS' ||
            !appointment.startedAt
        ) {
            return NextResponse.json({ error: 'No tienes acceso a esta videollamada' }, { status: 404 })
        }

        const endsAt = appointment.startedAt.getTime() + appointment.durationMinutes * 60_000
        if (Date.now() >= endsAt) {
            const endedAt = new Date()
            const result = await prisma.appointment.updateMany({
                where: { id, status: 'IN_PROGRESS' },
                data: { status: 'COMPLETED', endedAt },
            })

            if (result.count > 0) {
                try {
                    await createLiveKitRoomServiceClient()?.deleteRoom(getLiveKitRoomName(id))
                } catch (error) {
                    console.error('No se pudo cerrar la sala LiveKit vencida:', error)
                }
            }

            return NextResponse.json(
                { error: 'El tiempo de esta consulta ya finalizó' },
                { status: 410 }
            )
        }

        const roomName = getLiveKitRoomName(id)
        const token = new AccessToken(apiKey, apiSecret, {
            identity: profile.id,
            name: profile.fullName,
            ttl: '1h',
        })

        token.addGrant({
            room: roomName,
            roomJoin: true,
            canPublish: true,
            canSubscribe: true,
            canPublishData: true,
        })

        return NextResponse.json(
            { serverUrl, token: await token.toJwt(), startedAt: appointment.startedAt },
            { headers: { 'Cache-Control': 'no-store' } }
        )
    } catch (error) {
        console.error('Error al generar el token de LiveKit:', error)
        return NextResponse.json(
            { error: 'No se pudo preparar la videollamada' },
            { status: 500 }
        )
    }
}
