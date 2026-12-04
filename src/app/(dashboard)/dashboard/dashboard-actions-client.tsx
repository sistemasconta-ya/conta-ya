'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { acceptAppointment } from '@/actions/appointments'
import { toggleProfessionalAvailability } from '@/actions/profile'
import { CheckCircle2, Loader2, Video, Clock, Calendar, User, Power, AlertTriangle, ExternalLink } from 'lucide-react'
import { formatDate } from '@/lib/utils'

interface PendingAppointmentProps {
    appointments: Array<{
        id: string
        status: string
        scheduledAt: Date | string | null
        durationMinutes: number
        createdAt: Date | string
        roomUrl: string | null
        patient: {
            id: string
            fullName: string
            email: string
            phone: string | null
        }
    }>
}

export function ProfessionalPendingRequests({ appointments }: PendingAppointmentProps) {
    const router = useRouter()
    const [loadingId, setLoadingId] = useState<string | null>(null)

    const handleAccept = async (id: string) => {
        setLoadingId(id)
        try {
            await acceptAppointment(id)
            router.refresh()
        } catch (err) {
            console.error(err)
        } finally {
            setLoadingId(null)
        }
    }

    if (appointments.length === 0) {
        return (
            <div className="p-6 bg-slate-50 border border-slate-200/80 rounded-2xl text-center">
                <p className="text-xs text-slate-500 font-medium">No hay solicitudes de consulta pendientes en este momento.</p>
            </div>
        )
    }

    return (
        <div className="space-y-3">
            {appointments.map((app) => (
                <div
                    key={app.id}
                    className="p-4 bg-amber-50/50 border border-amber-200/70 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-amber-100 flex items-center justify-center text-amber-800 shrink-0">
                            <User className="w-5 h-5" />
                        </div>
                        <div>
                            <h4 className="font-bold text-slate-900 text-sm">{app.patient.fullName}</h4>
                            <p className="text-xs text-slate-500">
                                Tel: {app.patient.phone || 'No especificado'} • Solicitado: {formatDate(app.createdAt)}
                            </p>
                        </div>
                    </div>

                    <button
                        onClick={() => handleAccept(app.id)}
                        disabled={loadingId === app.id}
                        className="inline-flex items-center justify-center gap-1.5 bg-emerald-900 hover:bg-emerald-950 text-white text-xs font-semibold px-4 py-2.5 rounded-xl transition-all shadow-sm cursor-pointer disabled:opacity-50 shrink-0"
                    >
                        {loadingId === app.id ? (
                            <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Aceptando...
                            </>
                        ) : (
                            <>
                                <CheckCircle2 className="w-3.5 h-3.5" /> Aceptar Consulta
                            </>
                        )}
                    </button>
                </div>
            ))}
        </div>
    )
}

interface ActiveSessionsProps {
    sessions: Array<{
        id: string
        status: string
        roomUrl: string | null
        patient?: { fullName: string } | null
        professional?: { fullName: string; professionalProfile?: { specialty: string } | null } | null
        durationMinutes: number
        scheduledAt: Date | string | null
    }>
    isProfessional: boolean
}

export function ActiveSessionsList({ sessions, isProfessional }: ActiveSessionsProps) {
    if (sessions.length === 0) return null

    return (
        <div className="space-y-3 mb-6">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">Consultas Activas y Confirmadas</h3>
            <div className="grid gap-3">
                {sessions.map((session) => {
                    const name = isProfessional
                        ? session.patient?.fullName || 'Paciente'
                        : session.professional?.fullName || 'Profesional Asignado'
                    const roomUrl = session.roomUrl || `/call/${session.id}`

                    return (
                        <div
                            key={session.id}
                            className="p-4 bg-emerald-50/60 border-2 border-emerald-900/30 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm"
                        >
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-xl bg-emerald-900 text-white flex items-center justify-center shrink-0">
                                    <Video className="w-5 h-5" />
                                </div>
                                <div>
                                    <div className="flex items-center gap-2">
                                        <h4 className="font-bold text-slate-900 text-sm">{name}</h4>
                                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-200 text-emerald-950 uppercase">
                                            {session.status === 'IN_PROGRESS' ? 'En Curso' : 'Confirmada'}
                                        </span>
                                    </div>
                                    <p className="text-xs text-slate-600 flex items-center gap-1.5 mt-0.5">
                                        <Clock className="w-3.5 h-3.5 text-emerald-900" />
                                        Sesión de {session.durationMinutes} minutos lista para iniciar
                                    </p>
                                </div>
                            </div>

                            <Link
                                href={roomUrl}
                                className="inline-flex items-center justify-center gap-2 bg-emerald-900 hover:bg-emerald-950 text-white text-xs font-bold px-5 py-2.5 rounded-xl transition-all shadow-md shadow-emerald-900/20 shrink-0"
                            >
                                <Video className="w-4 h-4" /> Entrar a la Sala Virtual
                            </Link>
                        </div>
                    )
                })}
            </div>
        </div>
    )
}

interface ProfessionalAvailabilityToggleProps {
    initialIsOnline: boolean
    isMpConnected: boolean
}

export function ProfessionalAvailabilityToggle({
    initialIsOnline,
    isMpConnected,
}: ProfessionalAvailabilityToggleProps) {
    const router = useRouter()
    const [isOnline, setIsOnline] = useState(initialIsOnline)
    const [loading, setLoading] = useState(false)
    const [errorMsg, setErrorMsg] = useState<string | null>(null)
    const [showMpAlert, setShowMpAlert] = useState(false)

    const handleToggle = async () => {
        setErrorMsg(null)

        // Si está apagado y quiere conectarse:
        if (!isOnline && !isMpConnected) {
            setShowMpAlert(true)
            return
        }

        setLoading(true)
        try {
            const res = await toggleProfessionalAvailability(!isOnline)
            if (res.error) {
                setErrorMsg(res.error)
                if (res.requiresMpConnect) {
                    setShowMpAlert(true)
                }
            } else if (typeof res.isOnline === 'boolean') {
                setIsOnline(res.isOnline)
                setShowMpAlert(false)
                router.refresh()
            }
        } catch (err) {
            console.error('Error toggling availability:', err)
            setErrorMsg('No se pudo actualizar la disponibilidad')
        } finally {
            setLoading(false)
        }
    }

    return (
        <div className="bg-white border border-slate-200/80 shadow-sm p-5 rounded-3xl space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3.5">
                    <div
                        className={`w-11 h-11 rounded-2xl flex items-center justify-center transition-colors shrink-0 ${
                            isOnline
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-slate-100 text-slate-400'
                        }`}
                    >
                        <Power className="w-5 h-5" />
                    </div>
                    <div>
                        <div className="flex items-center gap-2">
                            <h3 className="font-bold text-slate-900 text-base">
                                {isOnline ? 'Disponibilidad En Línea' : 'Disponibilidad Pausada'}
                            </h3>
                            <span
                                className={`inline-flex items-center gap-1.5 text-[10px] font-bold px-2.5 py-0.5 rounded-full ${
                                    isOnline
                                        ? 'bg-emerald-100 text-emerald-900'
                                        : 'bg-slate-100 text-slate-600'
                                }`}
                            >
                                <span
                                    className={`w-1.5 h-1.5 rounded-full ${
                                        isOnline ? 'bg-emerald-600 animate-pulse' : 'bg-slate-400'
                                    }`}
                                />
                                {isOnline ? 'Visible en el mapa' : 'Desconectado'}
                            </span>
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5">
                            {isOnline
                                ? 'Los pacientes pueden encontrarte y solicitarte consultas inmediatas.'
                                : 'No recibirás nuevas solicitudes de consultas hasta que te conectes.'}
                        </p>
                    </div>
                </div>

                <button
                    type="button"
                    onClick={handleToggle}
                    disabled={loading}
                    className={`inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl font-bold text-xs transition-all shadow-sm cursor-pointer disabled:opacity-50 shrink-0 ${
                        isOnline
                            ? 'bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200'
                            : 'bg-emerald-900 hover:bg-emerald-950 text-white'
                    }`}
                >
                    {loading ? (
                        <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" /> Actualizando...
                        </>
                    ) : isOnline ? (
                        'Ponerse en Pausa'
                    ) : (
                        'Conectarse En Línea'
                    )}
                </button>
            </div>

            {/* Alerta si falta vincular Mercado Pago */}
            {showMpAlert && (
                <div className="mp-alert-box p-4 sm:p-5 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4 animate-in fade-in duration-200 shadow-sm">
                    <div className="flex items-start gap-3">
                        <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                        <div className="space-y-1">
                            <p className="mp-alert-title text-sm font-extrabold">
                                Mercado Pago requerido para estar en línea
                            </p>
                            <p className="mp-alert-desc text-xs font-semibold leading-relaxed">
                                Para recibir tus honorarios (70% automático por consulta) y poder recibir pacientes, debés vincular tu cuenta de Mercado Pago.
                            </p>
                        </div>
                    </div>
                    <Link
                        href="/profile"
                        className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#009EE3] hover:bg-[#008ED0] text-white font-extrabold text-xs shadow-md shadow-[#009EE3]/25 transition-colors shrink-0"
                    >
                        Vincular en mi Perfil
                    </Link>
                </div>
            )}

            {errorMsg && !showMpAlert && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                    {errorMsg}
                </div>
            )}
        </div>
    )
}
