'use client'

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
    ControlBar,
    LayoutContextProvider,
    LiveKitRoom,
    ParticipantTile,
    RoomAudioRenderer,
    useTracks,
} from '@livekit/components-react'
import {
    DisconnectReason,
    MediaDeviceFailure,
    RoomConnectOptions,
    RoomOptions,
    Track,
    VideoPresets,
} from 'livekit-client'
import { completeAppointment, startAppointmentSession } from '@/actions/appointments'
import { AlertTriangle, Clock, Loader2, PhoneOff, Shield } from 'lucide-react'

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

const LIVEKIT_ROOM_OPTIONS: RoomOptions = {
    adaptiveStream: true,
    dynacast: true,
    stopLocalTrackOnUnpublish: true,
    publishDefaults: {
        simulcast: true,
        videoEncoding: VideoPresets.h540.encoding,
        screenShareEncoding: VideoPresets.h720.encoding,
    },
    videoCaptureDefaults: {
        resolution: VideoPresets.h540.resolution,
    },
    audioCaptureDefaults: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
    },
}

const LIVEKIT_CONNECT_OPTIONS: RoomConnectOptions = {
    autoSubscribe: true,
    maxRetries: 3,
    peerConnectionTimeout: 20000,
}

/**
 * Temporizador aislado para evitar que el tick de 1 segundo re-renderice <LiveKitRoom>.
 */
const SessionCountdownTimer = memo(function SessionCountdownTimer({
    durationMinutes,
    startedAt,
    isActive,
    onTimeExpired,
}: {
    durationMinutes: number
    startedAt: Date | string | null
    isActive: boolean
    onTimeExpired: () => void
}) {
    const [secondsLeft, setSecondsLeft] = useState(durationMinutes * 60)
    const expiredFiredRef = useRef(false)
    const onTimeExpiredRef = useRef(onTimeExpired)

    useEffect(() => {
        onTimeExpiredRef.current = onTimeExpired
    }, [onTimeExpired])

    useEffect(() => {
        if (!isActive || !startedAt) return

        const startMs = new Date(startedAt).getTime()
        if (!Number.isFinite(startMs)) return

        const updateTimer = () => {
            const elapsedSeconds = Math.floor((Date.now() - startMs) / 1000)
            const remaining = Math.max(0, durationMinutes * 60 - elapsedSeconds)
            setSecondsLeft(remaining)

            if (remaining === 0 && !expiredFiredRef.current) {
                expiredFiredRef.current = true
                onTimeExpiredRef.current()
            }
        }

        updateTimer()
        const timer = setInterval(updateTimer, 1000)
        return () => clearInterval(timer)
    }, [durationMinutes, isActive, startedAt])

    const mins = Math.floor(secondsLeft / 60)
    const secs = secondsLeft % 60
    const formattedTime = `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`

    return (
        <div className="flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 px-2 py-1.5 font-mono text-xs font-bold text-slate-200 sm:px-3">
            <Clock className="h-4 w-4 text-emerald-400" />
            <span>{formattedTime}</span>
        </div>
    )
})

const CAMERA_TRACK_SOURCES = [{ source: Track.Source.Camera, withPlaceholder: true }]
const SCREEN_TRACK_SOURCES = [{ source: Track.Source.ScreenShare, withPlaceholder: false }]

/**
 * Mosaico de video estable: usa keys por participant.identity y nunca desmonta
 * los tiles al mutear micrófono/cámara o variar la calidad de conexión.
 */
const ConsultationStage = memo(function ConsultationStage({
    onMediaDeviceError,
}: {
    onMediaDeviceError: (msg: string) => void
}) {
    const cameraTracks = useTracks(CAMERA_TRACK_SOURCES, { onlySubscribed: false })
    const screenTracks = useTracks(SCREEN_TRACK_SOURCES, { onlySubscribed: false })

    // Garantizar 1 tile de cámara único y estable por participante
    const uniqueCameraTracks = useMemo(() => {
        const seen = new Set<string>()
        const list = []
        for (const trackRef of cameraTracks) {
            const identity = trackRef.participant.identity
            if (!seen.has(identity)) {
                seen.add(identity)
                list.push(trackRef)
            }
        }
        return list
    }, [cameraTracks])

    const allTiles = useMemo(
        () => [...screenTracks, ...uniqueCameraTracks],
        [screenTracks, uniqueCameraTracks]
    )

    const gridColsClass =
        allTiles.length <= 1
            ? 'grid-cols-1'
            : allTiles.length === 2
            ? 'grid-cols-1 md:grid-cols-2'
            : 'grid-cols-1 sm:grid-cols-2'

    const handleControlDeviceError = useCallback(
        (error: { source: Track.Source; error: Error }) => {
            console.warn('Error de dispositivo en barra de controles:', error)
            onMediaDeviceError(
                'No se pudo acceder a la cámara o al micrófono. Verificá los permisos del navegador.'
            )
        },
        [onMediaDeviceError]
    )

    return (
        <LayoutContextProvider>
            <div className="flex h-full min-h-[520px] flex-col justify-between bg-slate-900 sm:min-h-[600px]">
                <div className={`grid flex-1 gap-3 p-3 ${gridColsClass}`}>
                    {allTiles.map((trackRef) => {
                        const tileKey =
                            trackRef.source === Track.Source.ScreenShare
                                ? `${trackRef.participant.identity}-screen`
                                : trackRef.participant.identity

                        return (
                            <div
                                key={tileKey}
                                className="relative min-h-[240px] overflow-hidden rounded-2xl border border-slate-800 bg-slate-950"
                            >
                                <ParticipantTile
                                    trackRef={trackRef}
                                    className="h-full w-full"
                                />
                            </div>
                        )
                    })}
                </div>

                <RoomAudioRenderer />

                <div className="border-t border-slate-800 bg-slate-950/90 px-3 py-2">
                    <ControlBar
                        variation="minimal"
                        controls={{
                            microphone: true,
                            camera: true,
                            screenShare: true,
                            chat: false,
                            leave: false,
                            settings: false,
                        }}
                        onDeviceError={handleControlDeviceError}
                    />
                </div>
            </div>
        </LayoutContextProvider>
    )
})

export default function CallClient({ appointment, isProfessional }: CallClientProps) {
    const router = useRouter()
    const routerRef = useRef(router)
    useEffect(() => {
        routerRef.current = router
    }, [router])

    const [status, setStatus] = useState(appointment.status)
    const [credentials, setCredentials] = useState<LiveKitCredentials | null>(null)
    const [callError, setCallError] = useState<string | null>(null)
    const [mediaWarning, setMediaWarning] = useState<string | null>(null)
    const [focusLockNotice, setFocusLockNotice] = useState<string | null>(null)
    const [isEnding, setIsEnding] = useState(false)
    const [focusLocked, setFocusLocked] = useState(
        appointment.status === 'IN_PROGRESS' ||
            appointment.status === 'ACCEPTED' ||
            appointment.status === 'SEARCHING'
    )
    const [connectionAttempt, setConnectionAttempt] = useState(0)
    const [sessionStartedAt, setSessionStartedAt] = useState(appointment.startedAt)

    const isEndingRef = useRef(false)
    const completionInFlightRef = useRef(false)
    const fetchedAttemptRef = useRef<number | null>(null)

    useEffect(() => {
        if (status !== 'ACCEPTED' && status !== 'SEARCHING') return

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

    // Focus Mode: bloquear botón Atrás y cierre/recarga de pestaña mientras la consulta está activa
    useEffect(() => {
        if (!focusLocked) return

        window.history.pushState({ callFocusLock: true }, '', window.location.href)

        const handleBeforeUnload = (event: BeforeUnloadEvent) => {
            if (isEndingRef.current) return
            event.preventDefault()
            event.returnValue = ''
        }

        const handlePopState = () => {
            if (isEndingRef.current) return
            window.history.pushState({ callFocusLock: true }, '', window.location.href)
            setFocusLockNotice(
                'La consulta está en curso. Para salir debés presionar "Finalizar consulta".'
            )
        }

        window.addEventListener('beforeunload', handleBeforeUnload)
        window.addEventListener('popstate', handlePopState)

        return () => {
            window.removeEventListener('beforeunload', handleBeforeUnload)
            window.removeEventListener('popstate', handlePopState)
        }
    }, [focusLocked])

    useEffect(() => {
        if (status !== 'IN_PROGRESS') return
        if (fetchedAttemptRef.current === connectionAttempt) return

        fetchedAttemptRef.current = connectionAttempt
        let isCurrent = true

        fetch(`/api/appointments/${encodeURIComponent(appointment.id)}/livekit-token`, {
            method: 'POST',
            cache: 'no-store',
        })
            .then(async (response) => {
                const result = (await response.json()) as LiveKitCredentials & { error?: string }
                if (response.status === 410) {
                    routerRef.current.push('/appointments')
                    routerRef.current.refresh()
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
                fetchedAttemptRef.current = null
                setCallError(
                    error instanceof Error
                        ? error.message
                        : 'No se pudo conectar con la videollamada. Inténtalo nuevamente.'
                )
            })

        return () => {
            isCurrent = false
        }
    }, [appointment.id, connectionAttempt, status])

    const handleTimeExpired = useCallback(() => {
        if (completionInFlightRef.current) return

        completionInFlightRef.current = true
        isEndingRef.current = true
        setFocusLocked(false)
        setIsEnding(true)

        completeAppointment(appointment.id)
            .then((result) => {
                if (!result.success) {
                    completionInFlightRef.current = false
                    isEndingRef.current = false
                    setFocusLocked(true)
                    setCallError(
                        result.error || 'No se pudo finalizar la sesión al terminar el tiempo'
                    )
                    setIsEnding(false)
                    return
                }
                routerRef.current.replace('/appointments')
                routerRef.current.refresh()
            })
            .catch((error: unknown) => {
                console.error('Error al finalizar la consulta por tiempo:', error)
                completionInFlightRef.current = false
                isEndingRef.current = false
                setFocusLocked(true)
                setCallError('No se pudo finalizar la sesión al terminar el tiempo')
                setIsEnding(false)
            })
    }, [appointment.id])

    const handleEndCall = async () => {
        if (!confirm('¿Estás seguro de que deseas finalizar la sesión de consulta?')) return
        isEndingRef.current = true
        setFocusLocked(false)
        setIsEnding(true)

        try {
            const result = await completeAppointment(appointment.id)
            if (!result.success) {
                isEndingRef.current = false
                setFocusLocked(true)
                setCallError(result.error || 'No se pudo finalizar la sesión')
                setIsEnding(false)
                return
            }
            router.replace('/appointments')
            router.refresh()
        } catch (error) {
            console.error('Error al finalizar la consulta:', error)
            isEndingRef.current = false
            setFocusLocked(true)
            setCallError('No se pudo finalizar la sesión. Inténtalo nuevamente.')
            setIsEnding(false)
        }
    }

    // Callbacks estables para que useLiveKitRoom nunca dispare room.connect() en re-renders
    const handleLiveKitConnected = useCallback(() => {
        setCallError(null)
    }, [])

    const handleLiveKitError = useCallback((error: Error) => {
        console.warn('Evento de error en LiveKit:', error)
        const message = error?.message?.toLowerCase() || ''
        if (
            message.includes('permission') ||
            message.includes('notallowed') ||
            message.includes('notfound') ||
            message.includes('device')
        ) {
            setMediaWarning(
                'No pudimos iniciar tu cámara o micrófono. Verificá los permisos del navegador.'
            )
            return
        }
        setMediaWarning('Inconveniente temporal de red o medios. Intentando mantener la conexión...')
    }, [])

    const handleMediaDeviceFailure = useCallback((failure?: MediaDeviceFailure) => {
        console.warn('Fallo de dispositivo multimedia:', failure)
        setMediaWarning(
            'No se pudo acceder a tu cámara o micrófono. Revisá los permisos del navegador para activarlos.'
        )
    }, [])

    const handleLiveKitDisconnected = useCallback((reason?: DisconnectReason) => {
        if (isEndingRef.current || reason === DisconnectReason.CLIENT_INITIATED) {
            return
        }

        if (reason === DisconnectReason.DUPLICATE_IDENTITY) {
            setCredentials(null)
            setCallError(
                'Se detectó otra pestaña o dispositivo conectado con tu usuario. Cerrá la otra ventana y reintentá.'
            )
            return
        }

        if (reason === DisconnectReason.ROOM_DELETED || reason === DisconnectReason.ROOM_CLOSED) {
            isEndingRef.current = true
            setFocusLocked(false)
            setCredentials(null)
            setCallError('La consulta fue finalizada. Redirigiendo a tus consultas...')
            routerRef.current.replace('/appointments')
            routerRef.current.refresh()
            return
        }

        setCredentials(null)
        setCallError('La conexión de video se interrumpió. Podés reintentar la conexión.')
    }, [])

    const handleControlDeviceError = useCallback((msg: string) => {
        setMediaWarning(msg)
    }, [])

    const otherPartyName = isProfessional
        ? appointment.patient.fullName
        : appointment.professional?.fullName || 'Profesional Asignado'
    const otherPartyRole = isProfessional
        ? 'Paciente'
        : appointment.professional?.professionalProfile?.specialty || 'Especialista'

    return (
        <main className="call-page fixed inset-0 z-50 overflow-y-auto bg-slate-950 p-2 font-sans text-white sm:p-4 md:p-6">
            <div className="call-room-shell mx-auto flex min-h-full w-full max-w-6xl flex-col gap-4 rounded-3xl border border-slate-800/80 bg-slate-950/95 p-3 shadow-2xl backdrop-blur-xl sm:gap-5 sm:rounded-[32px] sm:p-5 md:p-7">
                {focusLockNotice && (
                    <div
                        role="status"
                        className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/15 px-4 py-2.5 text-xs font-medium text-amber-200"
                    >
                        <div className="flex items-center gap-2">
                            <Shield className="h-4 w-4 shrink-0 text-amber-400" />
                            <span>{focusLockNotice}</span>
                        </div>
                        <button
                            type="button"
                            onClick={() => setFocusLockNotice(null)}
                            className="shrink-0 font-semibold text-amber-300 underline underline-offset-2 hover:text-amber-100 cursor-pointer"
                        >
                            Entendido
                        </button>
                    </div>
                )}

                {callError && (
                    <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
                        {callError}
                    </p>
                )}

                {mediaWarning && (
                    <div
                        role="status"
                        className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200"
                    >
                        <div className="flex items-center gap-2">
                            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                            <span>{mediaWarning}</span>
                        </div>
                        <button
                            type="button"
                            onClick={() => setMediaWarning(null)}
                            className="shrink-0 font-semibold text-amber-300 underline underline-offset-2 hover:text-amber-100"
                        >
                            Ocultar
                        </button>
                    </div>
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
                        <SessionCountdownTimer
                            durationMinutes={appointment.durationMinutes}
                            startedAt={sessionStartedAt}
                            isActive={status === 'IN_PROGRESS'}
                            onTimeExpired={handleTimeExpired}
                        />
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
                        options={LIVEKIT_ROOM_OPTIONS}
                        connectOptions={LIVEKIT_CONNECT_OPTIONS}
                        onConnected={handleLiveKitConnected}
                        onError={handleLiveKitError}
                        onMediaDeviceFailure={handleMediaDeviceFailure}
                        onDisconnected={handleLiveKitDisconnected}
                        className="min-h-[520px] flex-1 overflow-hidden rounded-2xl bg-slate-900 sm:min-h-[600px]"
                        data-lk-theme="default"
                    >
                        <ConsultationStage onMediaDeviceError={handleControlDeviceError} />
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
                                        setMediaWarning(null)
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
