'use client'

import { useEffect, useState } from 'react'
import { CheckCircle2, Loader2, XCircle } from 'lucide-react'

interface ExtensionCompleteClientProps {
    appointmentId: string
    paymentId: string | null
    mpStatus: string | null
}

export default function ExtensionCompleteClient({
    appointmentId,
    paymentId,
    mpStatus,
}: ExtensionCompleteClientProps) {
    const [phase, setPhase] = useState<'confirming' | 'success' | 'error'>('confirming')
    const [message, setMessage] = useState('Confirmando el pago de extensión con Mercado Pago...')

    useEffect(() => {
        let isMounted = true

        const confirmExtension = async () => {
            if (mpStatus === 'failure' || mpStatus === 'rejected' || mpStatus === 'cancelled') {
                await fetch(`/api/appointments/${encodeURIComponent(appointmentId)}/extension-confirm`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ mpStatus }),
                }).catch(() => null)

                if (!isMounted) return
                setPhase('error')
                setMessage('El pago de extensión no se completó. Podés cerrar esta ventana.')
                window.opener?.postMessage(
                    { type: 'CONTAYA_EXTENSION_FAILED', appointmentId },
                    window.location.origin
                )
                window.setTimeout(() => window.close(), 1200)
                return
            }

            if (!paymentId || paymentId === 'null') {
                // Si Mercado Pago no envió paymentId en query, notificamos al opener para que verifique por polling
                window.opener?.postMessage(
                    { type: 'CONTAYA_EXTENSION_CHECK', appointmentId },
                    window.location.origin
                )
                setPhase('success')
                setMessage('Verificando acreditación en la sala...')
                window.setTimeout(() => window.close(), 900)
                return
            }

            try {
                const res = await fetch(
                    `/api/appointments/${encodeURIComponent(appointmentId)}/extension-confirm`,
                    {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ paymentId, mpStatus }),
                    }
                )
                const data = (await res.json().catch(() => ({}))) as {
                    ok?: boolean
                    mpStatus?: string
                }

                if (!isMounted) return

                if (res.ok && data.ok && data.mpStatus === 'approved') {
                    setPhase('success')
                    setMessage('¡Extensión acreditada! Sumando hasta 20 minutos a tu sesión...')
                    window.opener?.postMessage(
                        { type: 'CONTAYA_EXTENSION_PAID', appointmentId },
                        window.location.origin
                    )
                    window.setTimeout(() => window.close(), 700)
                    return
                }

                if (res.ok && (data.mpStatus === 'pending' || data.mpStatus === 'in_process')) {
                    setPhase('success')
                    setMessage('Pago en proceso de acreditación. Podés cerrar esta ventana.')
                    window.opener?.postMessage(
                        { type: 'CONTAYA_EXTENSION_CHECK', appointmentId },
                        window.location.origin
                    )
                    window.setTimeout(() => window.close(), 1200)
                    return
                }

                setPhase('error')
                setMessage('No se pudo confirmar la extensión. Podés cerrar esta ventana y reintentar.')
                window.opener?.postMessage(
                    { type: 'CONTAYA_EXTENSION_FAILED', appointmentId },
                    window.location.origin
                )
            } catch {
                if (!isMounted) return
                setPhase('error')
                setMessage('Error de conexión confirmando el pago. Cerrá esta ventana para continuar en la llamada.')
            }
        }

        confirmExtension()

        return () => {
            isMounted = false
        }
    }, [appointmentId, mpStatus, paymentId])

    return (
        <main className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950 p-6 text-white">
            <div className="w-full max-w-sm rounded-3xl border border-slate-800 bg-slate-900 p-7 text-center shadow-2xl space-y-4">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-800">
                    {phase === 'confirming' ? (
                        <Loader2 className="h-6 w-6 animate-spin text-emerald-400" />
                    ) : phase === 'success' ? (
                        <CheckCircle2 className="h-6 w-6 text-emerald-400" />
                    ) : (
                        <XCircle className="h-6 w-6 text-rose-400" />
                    )}
                </div>

                <h1 className="text-base font-bold text-slate-100">
                    {phase === 'confirming'
                        ? 'Procesando extensión'
                        : phase === 'success'
                        ? '¡Extensión confirmada!'
                        : 'Extensión no completada'}
                </h1>

                <p className="text-xs text-slate-400 leading-relaxed">{message}</p>

                <button
                    type="button"
                    onClick={() => window.close()}
                    className="w-full rounded-xl bg-emerald-700 hover:bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white cursor-pointer"
                >
                    Cerrar esta ventana
                </button>
            </div>
        </main>
    )
}
