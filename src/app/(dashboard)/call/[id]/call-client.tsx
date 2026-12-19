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
import { FIVE_MINUTES_WARNING_SECONDS } from '@/lib/pricing'
import { formatCurrency } from '@/lib/utils'
import {
    AlertTriangle,
    CheckCircle2,
    Clock,
    ExternalLink,
    Loader2,
    PhoneOff,
    PlusCircle,
    Shield,
    X,
} from 'lucide-react'

interface CallClientProps {
    appointment: {
        id: string
        status: string
        startedAt: Date | string | null
        endsAt: Date | string | null
        durationMinutes: number
        extensionCount: number
        extensionPendingUntil: Date | string | null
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
    extensionPrice: number
}

interface LiveKitCredentials {
    serverUrl: string
    token: string
    startedAt: string | null
    endsAt?: string | null
    extensionCount?: number
    extensionPendingUntil?: string | null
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

function playSoftFiveMinuteChime() {
    try {
        const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext })
                .webkitAudioContext
        if (!AudioCtx) return

        const ctx = new AudioCtx()
        const notes = [523.25, 659.25] // C5 -> E5 suave
        notes.forEach((freq, idx) => {
            const osc = ctx.createOscillator()
            const gain = ctx.createGain()
            osc.type = 'sine'
            osc.frequency.value = freq
            const startAt = ctx.currentTime + idx * 0.16
            gain.gain.setValueAtTime(0.001, startAt)
            gain.gain.exponentialRampToValueAtTime(0.11, startAt + 0.03)
            gain.gain.exponentialRampToValueAtTime(0.001, startAt + 0.4)
            osc.connect(gain)
            gain.connect(ctx.destination)
            osc.start(startAt)
            osc.stop(startAt + 0.42)
        })
    } catch {
        // Ignorar si el navegador bloquea reproducción de audio
    }
}

/**
 * Temporizador aislado + tarjeta flotante de aviso a los 5 minutos.
 * El tick de 1 segundo vive íntegramente aquí dentro para NO re-renderizar <LiveKitRoom>.
 */
const SessionCountdownTimer = memo(function SessionCountdownTimer({
    durationMinutes,
    startedAt,
    endsAt,
    extensionPendingUntil,
    isActive,
    isProfessional,
    extensionPrice,
    isExtending,
    onRequestExtend,
    onTimeExpired,
}: {
    durationMinutes: number
    startedAt: Date | string | null
    endsAt: Date | string | null
    extensionPendingUntil: Date | string | null
    isActive: boolean
    isProfessional: boolean
    extensionPrice: number
    isExtending: boolean
    onRequestExtend: () => void
    onTimeExpired: () => void
}) {
    const [secondsLeft, setSecondsLeft] = useState(durationMinutes * 60)
    const [inGracePeriod, setInGracePeriod] = useState(false)
    const [dismissedWarningKey, setDismissedWarningKey] = useState<string | null>(null)
    const expiredFiredRef = useRef(false)
    const chimedForEndKeyRef = useRef<string | null>(null)
    const onTimeExpiredRef = useRef(onTimeExpired)

    useEffect(() => {
        onTimeExpiredRef.current = onTimeExpired
    }, [onTimeExpired])

    const endKey = endsAt ? String(endsAt) : startedAt ? `${startedAt}-${durationMinutes}` : 'init'

    useEffect(() => {
        expiredFiredRef.current = false
    }, [endKey, extensionPendingUntil])

    useEffect(() => {
        if (!isActive) return

        const effectiveEndMs = endsAt
            ? new Date(endsAt).getTime()
            : startedAt
            ? new Date(startedAt).getTime() + durationMinutes * 60_000
            : NaN

        if (!Number.isFinite(effectiveEndMs)) return

        const graceMs = extensionPendingUntil
            ? new Date(extensionPendingUntil).getTime()
            : 0

        const updateTimer = () => {
            const nowMs = Date.now()
            const remaining = Math.max(0, Math.ceil((effectiveEndMs - nowMs) / 1000))
            setSecondsLeft(remaining)

            if (remaining > 0 && remaining <= FIVE_MINUTES_WARNING_SECONDS) {
                if (chimedForEndKeyRef.current !== endKey) {
                    chimedForEndKeyRef.current = endKey
                    playSoftFiveMinuteChime()
                }
            }

            if (remaining === 0) {
                if (Number.isFinite(graceMs) && graceMs > nowMs) {
                    setInGracePeriod(true)
                    return
                }
                setInGracePeriod(false)
                if (!expiredFiredRef.current) {
                    expiredFiredRef.current = true
                    onTimeExpiredRef.current()
                }
            } else {
                setInGracePeriod(false)
            }
        }

        updateTimer()
        const timer = setInterval(updateTimer, 1000)
        return () => clearInterval(timer)
    }, [durationMinutes, endKey, endsAt, extensionPendingUntil, isActive, startedAt])

    const mins = Math.floor(secondsLeft / 60)
    const secs = secondsLeft % 60
    const formattedTime = `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`
    const isLowTime = isActive && secondsLeft > 0 && secondsLeft <= FIVE_MINUTES_WARNING_SECONDS
    const showFiveMinCard =
        (isLowTime || inGracePeriod) && dismissedWarningKey !== endKey

    return (
        <>
            <div
                className={`flex items-center gap-1.5 rounded-xl border px-2 py-1.5 font-mono text-xs font-bold transition-colors sm:px-3 ${
                    inGracePeriod
                        ? 'border-[#009EE3]/70 bg-[#009EE3]/20 text-sky-200'
                        : isLowTime
                        ? 'border-amber-500/70 bg-amber-500/20 text-amber-200'
                        : 'border-slate-700 bg-slate-800/80 text-slate-200'
                }`}
            >
                <Clock
                    className={`h-4 w-4 ${
                        inGracePeriod
                            ? 'text-[#009EE3] animate-pulse'
                            : isLowTime
                            ? 'text-amber-400 animate-pulse'
                            : 'text-emerald-400'
                    }`}
                />
                <span>{inGracePeriod ? 'Confirmando...' : formattedTime}</span>
            </div>

            {showFiveMinCard && (
                <aside
                    role="status"
                    className="fixed bottom-20 right-4 z-[60] w-[calc(100vw-2rem)] max-w-sm rounded-2xl border border-amber-500/50 bg-slate-900/95 p-4 text-left shadow-2xl backdrop-blur-md sm:bottom-6 sm:right-6"
                >
                    <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-500/20 text-amber-300">
                                <Clock className="h-4 w-4" />
                            </span>
                            <div>
                                <p className="text-xs font-extrabold text-amber-200 sm:text-sm">
                                    {inGracePeriod
                                        ? 'Esperando confirmación de extensión...'
                                        : 'Quedan 5 minutos de sesión'}
                                </p>
                            </div>
                        </div>
                        {!inGracePeriod && (
                            <button
                                type="button"
                                onClick={() => setDismissedWarningKey(endKey)}
                                aria-label="Cerrar aviso"
                                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200 cursor-pointer"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        )}
                    </div>

                    {isProfessional ? (
                        <p className="mt-2.5 text-xs leading-relaxed text-slate-300">
                            {inGracePeriod
                                ? 'El consultante está completando el pago de extensión. La sala permanecerá abierta durante el período de gracia.'
                                : 'Quedan 5 minutos · El consultante tiene disponible la extensión de hasta 20 minutos.'}
                        </p>
                    ) : (
                        <div className="mt-3 space-y-2.5">
                            <button
                                type="button"
                                onClick={onRequestExtend}
                                disabled={isExtending}
                                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#009EE3] hover:bg-[#008ED0] px-4 py-2.5 text-xs font-extrabold text-white shadow-md shadow-[#009EE3]/25 transition-colors cursor-pointer disabled:opacity-60"
                            >
                                {isExtending ? (
                                    <>
                                        <Loader2 className="h-4 w-4 animate-spin" />
                                        Abriendo Mercado Pago...
                                    </>
                                ) : (
                                    <>
                                        <PlusCircle className="h-4 w-4" />
                                        Extender sesión — Hasta 20 minutos ({formatCurrency(extensionPrice)})
                                    </>
                                )}
                            </button>
                            <p className="text-[11px] leading-relaxed text-slate-300">
                                Podés finalizar la consulta cuando quieras; no es obligatorio consumir los 20 minutos completos.
                            </p>
                        </div>
                    )}
                </aside>
            )}
        </>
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

export default function CallClient({
    appointment,
    isProfessional,
    extensionPrice,
}: CallClientProps) {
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
    const [extensionToast, setExtensionToast] = useState<string | null>(null)
    const [popupBlockedUrl, setPopupBlockedUrl] = useState<string | null>(null)
    const [isEnding, setIsEnding] = useState(false)
    const [isExtending, setIsExtending] = useState(false)
    const [focusLocked, setFocusLocked] = useState(
        appointment.status === 'IN_PROGRESS' ||
            appointment.status === 'ACCEPTED' ||
            appointment.status === 'SEARCHING'
    )
    const [connectionAttempt, setConnectionAttempt] = useState(0)
    const [sessionStartedAt, setSessionStartedAt] = useState(appointment.startedAt)
    const [sessionEndsAt, setSessionEndsAt] = useState(appointment.endsAt)
    const [sessionDurationMinutes, setSessionDurationMinutes] = useState(
        appointment.durationMinutes
    )
    const [extensionCount, setExtensionCount] = useState(appointment.extensionCount)
    const [extensionPendingUntil, setExtensionPendingUntil] = useState(
        appointment.extensionPendingUntil
    )

    const isEndingRef = useRef(false)
    const completionInFlightRef = useRef(false)
    const fetchedAttemptRef = useRef<number | null>(null)
    const lastSeenExtensionCountRef = useRef(appointment.extensionCount)
    const lastSeenEndsAtRef = useRef<string | null>(
        appointment.endsAt ? String(appointment.endsAt) : null
    )
    const popupRef = useRef<Window | null>(null)

    const syncSessionStatus = useCallback(async () => {
        try {
            const res = await fetch(
                `/api/appointments/${encodeURIComponent(appointment.id)}/status`,
                { cache: 'no-store' }
            )
            if (!res.ok) return

            const data = (await res.json()) as {
                status?: string
                startedAt?: string | null
                endsAt?: string | null
                durationMinutes?: number
                extensionCount?: number
                extensionPendingUntil?: string | null
            }

            if (data.status === 'COMPLETED' && !isEndingRef.current) {
                isEndingRef.current = true
                setFocusLocked(false)
                setCredentials(null)
                routerRef.current.replace('/appointments')
                routerRef.current.refresh()
                return
            }

            if (data.startedAt) setSessionStartedAt(data.startedAt)
            if (typeof data.durationMinutes === 'number') {
                setSessionDurationMinutes(data.durationMinutes)
            }
            setExtensionPendingUntil(data.extensionPendingUntil ?? null)

            const nextEndsAt = data.endsAt ?? null
            const nextExtCount =
                typeof data.extensionCount === 'number'
                    ? data.extensionCount
                    : lastSeenExtensionCountRef.current

            if (
                nextExtCount > lastSeenExtensionCountRef.current ||
                (nextEndsAt &&
                    lastSeenEndsAtRef.current &&
                    new Date(nextEndsAt).getTime() >
                        new Date(lastSeenEndsAtRef.current).getTime() + 60_000)
            ) {
                lastSeenExtensionCountRef.current = nextExtCount
                setExtensionCount(nextExtCount)
                setPopupBlockedUrl(null)
                setExtensionToast('¡Sesión extendida! Se sumaron hasta 20 minutos')
                window.setTimeout(() => setExtensionToast(null), 6000)
            }

            if (nextEndsAt) {
                lastSeenEndsAtRef.current = nextEndsAt
                setSessionEndsAt(nextEndsAt)
            }
        } catch {
            // Silenciar errores puntuales de polling
        }
    }, [appointment.id])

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
                    isEndingRef.current = true
                    setFocusLocked(false)
                    routerRef.current.replace('/appointments')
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
                if (result.endsAt) {
                    lastSeenEndsAtRef.current = result.endsAt
                    setSessionEndsAt(result.endsAt)
                }
                if (typeof result.extensionCount === 'number') {
                    lastSeenExtensionCountRef.current = result.extensionCount
                    setExtensionCount(result.extensionCount)
                }
                if (result.extensionPendingUntil !== undefined) {
                    setExtensionPendingUntil(result.extensionPendingUntil)
                }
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

    // Polling de sincronización de tiempo/extensiones cada 3s para ambos participantes
    useEffect(() => {
        if (status !== 'IN_PROGRESS') return

        const interval = setInterval(() => {
            syncSessionStatus()
        }, 3000)

        return () => clearInterval(interval)
    }, [status, syncSessionStatus])

    // Escuchar postMessage desde el popup de Mercado Pago
    useEffect(() => {
        const handleMessage = (event: MessageEvent) => {
            if (event.origin !== window.location.origin) return
            const payload = event.data as { type?: string; appointmentId?: string } | null
            if (!payload || payload.appointmentId !== appointment.id) return

            if (
                payload.type === 'CONTAYA_EXTENSION_PAID' ||
                payload.type === 'CONTAYA_EXTENSION_CHECK'
            ) {
                syncSessionStatus()
            } else if (payload.type === 'CONTAYA_EXTENSION_FAILED') {
                setExtensionPendingUntil(null)
                setMediaWarning(
                    'El pago de extensión no se completó. Podés intentarlo nuevamente cuando quieras.'
                )
            }
        }

        window.addEventListener('message', handleMessage)
        return () => window.removeEventListener('message', handleMessage)
    }, [appointment.id, syncSessionStatus])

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

    const handleRequestExtend = useCallback(async () => {
        if (isProfessional || isExtending) return
        setIsExtending(true)
        setPopupBlockedUrl(null)

        try {
            const res = await fetch(
                `/api/appointments/${encodeURIComponent(appointment.id)}/extend`,
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                }
            )
            const data = (await res.json().catch(() => ({}))) as {
                initPoint?: string
                sandboxInitPoint?: string
                extensionPendingUntil?: string
                error?: string
            }

            if (!res.ok) {
                setMediaWarning(data.error || 'No se pudo iniciar la extensión.')
                return
            }

            if (data.extensionPendingUntil) {
                setExtensionPendingUntil(data.extensionPendingUntil)
            }

            const payUrl = data.initPoint || data.sandboxInitPoint
            if (!payUrl) {
                setMediaWarning('No se recibió el enlace de pago de Mercado Pago.')
                return
            }

            const width = 520
            const height = 720
            const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2))
            const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2))

            const popup = window.open(
                payUrl,
                'mp_extension',
                `width=${width},height=${height},left=${left},top=${top},resizable=yes,scrollbars=yes`
            )

            if (!popup) {
                setPopupBlockedUrl(payUrl)
                return
            }

            popupRef.current = popup
            const closeWatcher = window.setInterval(() => {
                if (!popupRef.current || popupRef.current.closed) {
                    window.clearInterval(closeWatcher)
                    popupRef.current = null
                    syncSessionStatus()
                }
            }, 1000)
        } catch (err) {
            console.error('Error solicitando extensión:', err)
            setMediaWarning('Error de conexión al preparar el pago de extensión.')
        } finally {
            setIsExtending(false)
        }
    }, [appointment.id, isExtending, isProfessional, syncSessionStatus])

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
                {extensionToast && (
                    <div
                        role="status"
                        className="flex items-center gap-2.5 rounded-xl border border-emerald-500/50 bg-emerald-500/15 px-4 py-3 text-xs font-bold text-emerald-200 shadow-lg"
                    >
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                        <span>{extensionToast}</span>
                    </div>
                )}

                {popupBlockedUrl && (
                    <div
                        role="alert"
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-[#009EE3]/60 bg-[#009EE3]/15 px-4 py-3 text-xs text-sky-100"
                    >
                        <span>Tu navegador bloqueó la ventana emergente de Mercado Pago.</span>
                        <a
                            href={popupBlockedUrl}
                            target="mp_extension"
                            rel="noopener noreferrer"
                            onClick={() => setPopupBlockedUrl(null)}
                            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#009EE3] hover:bg-[#008ED0] px-3.5 py-2 font-bold text-white shrink-0"
                        >
                            <ExternalLink className="h-3.5 w-3.5" />
                            Abrir pago en ventana nueva
                        </a>
                    </div>
                )}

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
                            className="shrink-0 font-semibold text-amber-300 underline underline-offset-2 hover:text-amber-100 cursor-pointer"
                        >
                            Ocultar
                        </button>
                    </div>
                )}

                <header className="flex w-full flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/80 px-3 py-3 sm:px-6 sm:py-3.5">
                    <div className="min-w-0">
                        <h1 className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-bold text-slate-100 sm:text-sm">
                            <span>Consulta con {otherPartyName}</span>
                            <span className="rounded-md border border-emerald-500/20 bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-400 sm:text-xs">
                                {otherPartyRole}
                            </span>
                            {extensionCount > 0 && (
                                <span className="rounded-md border border-sky-500/30 bg-sky-500/15 px-2 py-0.5 text-[10px] text-sky-300">
                                    +{extensionCount * 20} min extendidos
                                </span>
                            )}
                        </h1>
                        <p className="mt-0.5 text-[10px] text-slate-400 sm:text-[11px]">
                            ID de sesión: {appointment.id.slice(0, 8)}
                        </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-2 sm:gap-3">
                        {!isProfessional && status === 'IN_PROGRESS' && (
                            <button
                                type="button"
                                onClick={handleRequestExtend}
                                disabled={isExtending}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-[#009EE3] hover:bg-[#008ED0] px-3 py-1.5 text-[11px] font-bold text-white shadow-sm transition-colors cursor-pointer disabled:opacity-60"
                            >
                                {isExtending ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                    <PlusCircle className="h-3.5 w-3.5" />
                                )}
                                <span className="hidden sm:inline">Extender (Hasta 20 min)</span>
                                <span className="sm:hidden">+20 min</span>
                            </button>
                        )}

                        <SessionCountdownTimer
                            durationMinutes={sessionDurationMinutes}
                            startedAt={sessionStartedAt}
                            endsAt={sessionEndsAt}
                            extensionPendingUntil={extensionPendingUntil}
                            isActive={status === 'IN_PROGRESS'}
                            isProfessional={isProfessional}
                            extensionPrice={extensionPrice}
                            isExtending={isExtending}
                            onRequestExtend={handleRequestExtend}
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
                        className="flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-pink-600 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-pink-600/20 transition-colors hover:bg-pink-700 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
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
