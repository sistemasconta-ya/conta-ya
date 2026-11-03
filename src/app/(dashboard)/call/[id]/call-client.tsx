'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { LiveKitRoom, VideoConference } from '@livekit/components-react'
import { completeAppointment, startAppointmentSession } from '@/actions/appointments'
import { Clock, Loader2, PhoneOff, Shield } from 'lucide-react'

interface CallClientProps {
    appointment: {
        id: string
        status: string
        startedAt: Date | string | null
        durationMinutes: number
        patient: {
            id: string
            fullName: string
            email: string
            avatarUrl?: string | null
        }
        professional?: {
            id: string
            fullName: string
            email: string
            professionalProfile?: {
                specialty: string
                licenseNumber: string
            } | null
        } | null
    }
    isProfessional: boolean
}

interface LiveKitCredentials {
    serverUrl: string
    token: string
    startedAt: string | null
}

export default function CallClient({ appointment, isProfessional }: CallClientProps) {
    const router = useRouter()
    const [status, setStatus] = useState(appointment.status)
    const [credentials, setCredentials] = useState<LiveKitCredentials | null>(null)
    const [callError, setCallError] = useState<string | null>(null)
    const [isEnding, setIsEnding] = useState(false)
    const [connectionAttempt, setConnectionAttempt] = useState(0)
    const [sessionStartedAt, setSessionStartedAt] = useState(appointment.startedAt)
    const [secondsLeft, setSecondsLeft] = useState(appointment.durationMinutes * 60)
    const completionInFlight = useRef(false)

    useEffect(() => {
        if (status !== 'ACCEPTED') return

        let isCurrent = true
        startAppointmentSession(appointment.id)
            .then((result) => {
                if (!isCurrent) return
                if (!result.success) {
                    setCallError(result.error || 'No se pudo iniciar la sesión')
                    return
                }
                setStatus('IN_PROGRESS')
            })
            .catch((error: unknown) => {
                if (!isCurrent) return
                console.error('Error al iniciar la consulta:', error)
                setCallError('No se pudo iniciar la sesión. Inténtalo nuevamente.')
            })

        return () => {
            isCurrent = false
        }
    }, [appointment.id, status])

    useEffect(() => {
        if (status !== 'IN_PROGRESS') return

        let isCurrent = true
        fetch(`/api/appointments/${encodeURIComponent(appointment.id)}/livekit-token`, {
            method: 'POST',
            cache: 'no-store',
        })
            .then(async (response) => {
                const result = await response.json() as LiveKitCredentials & { error?: string }
                if (response.status === 410) {
                    router.push('/appointments')
                    router.refresh()
                    return null
                }
                if (!response.ok) {
                    throw new Error(result.error || 'No se pudo conectar con el servicio de video')
                }
                return result
            })
            .then((result) => {
                if (!isCurrent || !result) return
                setCredentials(result)
                setSessionStartedAt(result.startedAt)
            })
            .catch((error: unknown) => {
                if (!isCurrent) return
                console.error('Error al obtener acceso a LiveKit:', error)
                setCallError(
                    error instanceof Error
                        ? error.message
                        : 'No se pudo conectar con la videollamada. Inténtalo nuevamente.'
                )
            })

        return () => {
            isCurrent = false
        }
    }, [appointment.id, connectionAttempt, router, status])

    useEffect(() => {
        if (status !== 'IN_PROGRESS' || !sessionStartedAt) return

        const startedAt = new Date(sessionStartedAt).getTime()
        const updateTimer = () => {
            const elapsedSeconds = Math.floor((Date.now() - startedAt) / 1000)
            setSecondsLeft(Math.max(0, appointment.durationMinutes * 60 - elapsedSeconds))
        }

        updateTimer()
        const timer = setInterval(updateTimer, 1000)
        return () => clearInterval(timer)
    }, [appointment.durationMinutes, sessionStartedAt, status])

    useEffect(() => {
        if (
            status !== 'IN_PROGRESS' ||
            secondsLeft > 0 ||
            !credentials ||
            completionInFlight.current
        ) {
            return
        }

        completionInFlight.current = true
        setIsEnding(true)
        completeAppointment(appointment.id)
            .then((result) => {
                if (!result.success) {
                    setCallError(result.error || 'No se pudo finalizar la sesión al terminar el tiempo')
                    setIsEnding(false)
                    return
                }
                router.push('/appointments')
                router.refresh()
            })
            .catch((error: unknown) => {
                console.error('Error al finalizar la consulta por tiempo:', error)
                setCallError('No se pudo finalizar la sesión al terminar el tiempo')
                setIsEnding(false)
            })
    }, [appointment.id, credentials, router, secondsLeft, status])

    const handleEndCall = async () => {
        if (!confirm('¿Estás seguro de que deseas finalizar la sesión de consulta?')) return
        setIsEnding(true)

        try {
            const result = await completeAppointment(appointment.id)
            if (!result.success) {
                setCallError(result.error || 'No se pudo finalizar la sesión')
                setIsEnding(false)
                return
            }
            router.push('/appointments')
            router.refresh()
        } catch (error) {
            console.error('Error al finalizar la consulta:', error)
            setCallError('No se pudo finalizar la sesión. Inténtalo nuevamente.')
            setIsEnding(false)
        }
    }

    const otherPartyName = isProfessional
        ? appointment.patient.fullName
        : appointment.professional?.fullName || 'Profesional Asignado'
    const otherPartyRole = isProfessional
        ? 'Paciente'
        : appointment.professional?.professionalProfile?.specialty || 'Especialista'
    const mins = Math.floor(secondsLeft / 60)
    const secs = secondsLeft % 60
    const formattedTime = `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`

    return (
        <main className="call-page min-h-[calc(100vh-4rem)] p-2 font-sans text-white sm:p-4 md:p-6">
            <div className="call-room-shell mx-auto flex min-h-[calc(100vh-5rem)] w-full max-w-6xl flex-col gap-4 rounded-3xl border border-slate-800/80 bg-slate-950/95 p-3 shadow-2xl backdrop-blur-xl sm:min-h-[calc(100vh-6rem)] sm:gap-6 sm:rounded-[32px] sm:p-5 md:p-7">
                {callError && (
                    <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
                        {callError}
                    </p>
                )}

                <header className="flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/80 px-3 py-3 sm:px-6 sm:py-3.5">
                    <div className="min-w-0">
                        <h1 className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-bold text-slate-100 sm:text-sm">
                            <span>Consulta con {otherPartyName}</span>
                            <span className="rounded-md border border-emerald-500/20 bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-400 sm:text-xs">
                                {otherPartyRole}
                            </span>
                        </h1>
                        <p className="mt-0.5 text-[10px] text-slate-400 sm:text-[11px]">
                            ID de sesión: {appointment.id.slice(0, 8)}
                        </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-2 sm:gap-4">
                        <div className="flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 px-2 py-1.5 font-mono text-xs font-bold text-slate-200 sm:px-3">
                            <Clock className="h-4 w-4 text-emerald-400" />
                            <span>{formattedTime}</span>
                        </div>
                        <div className="hidden items-center gap-1 text-[11px] text-slate-400 lg:flex">
                            <Shield className="h-3.5 w-3.5 text-emerald-400" />
                            <span>Conexión segura</span>
                        </div>
                    </div>
                </header>

                {credentials ? (
                    <LiveKitRoom
                        serverUrl={credentials.serverUrl}
                        token={credentials.token}
                        connect
                        audio
                        video
                        onError={(error) => {
                            console.error('Error de conexión de LiveKit:', error)
                            setCallError('No se pudo acceder a la cámara o al micrófono. Revisa los permisos del navegador.')
                            setCredentials(null)
                        }}
                        onMediaDeviceFailure={(failure) => {
                            console.error('Falló el dispositivo multimedia:', failure)
                            setCallError('No se pudo acceder a la cámara o al micrófono. Revisa los permisos del navegador.')
                            setCredentials(null)
                        }}
                        onDisconnected={() => {
                            setCredentials(null)
                            setCallError('La conexión de video se interrumpió.')
                        }}
                        className="min-h-[520px] flex-1 overflow-hidden rounded-2xl bg-slate-900 sm:min-h-[600px]"
                        data-lk-theme="default"
                    >
                        <VideoConference />
                    </LiveKitRoom>
                ) : (
                    <div className="flex min-h-[520px] flex-1 flex-col items-center justify-center gap-3 rounded-2xl border border-slate-800 bg-slate-900 text-center sm:min-h-[600px]">
                        {callError ? (
                            <>
                                <p className="text-sm text-slate-300">La videollamada no pudo conectarse.</p>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setCallError(null)
                                        setConnectionAttempt((attempt) => attempt + 1)
                                    }}
                                    className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-600"
                                >
                                    Reintentar conexión
                                </button>
                            </>
                        ) : (
                            <>
                                <Loader2 className="h-8 w-8 animate-spin text-emerald-400" />
                                <p className="text-sm text-slate-300">Conectando la videollamada...</p>
                            </>
                        )}
                    </div>
                )}

                <footer className="flex justify-center">
                    <button
                        type="button"
                        onClick={handleEndCall}
                        disabled={isEnding}
                        className="flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-pink-600 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-pink-600/20 transition-colors hover:bg-pink-700 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        {isEnding ? (
                            <>
                                <Loader2 className="h-4 w-4 animate-spin" /> Finalizando...
                            </>
                        ) : (
                            <>
                                <PhoneOff className="h-5 w-5" /> Finalizar consulta
                            </>
                        )}
                    </button>
                </footer>
            </div>
        </main>
    )
}
