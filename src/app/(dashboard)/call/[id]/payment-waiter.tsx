'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { CheckCircle2, Loader2, ShieldCheck } from 'lucide-react'

interface PaymentVerificationWaiterProps {
    appointmentId: string
    paymentId: string | null
    mpStatus: string | null
}

export default function PaymentVerificationWaiter({
    appointmentId,
    paymentId,
    mpStatus,
}: PaymentVerificationWaiterProps) {
    const router = useRouter()
    const [statusMessage, setStatusMessage] = useState(
        mpStatus === 'pending'
            ? 'Estamos esperando que Mercado Pago acredite tu pago...'
            : 'Verificando la confirmación de tu pago con Mercado Pago...'
    )
    const [timedOut, setTimedOut] = useState(false)

    useEffect(() => {
        let isMounted = true
        let attempts = 0
        const maxAttempts = 40 // ~60 segundos

        const checkStatus = async () => {
            attempts += 1
            try {
                const qs = paymentId ? `?paymentId=${encodeURIComponent(paymentId)}` : ''
                const res = await fetch(
                    `/api/appointments/${encodeURIComponent(appointmentId)}/status${qs}`,
                    { cache: 'no-store' }
                )
                if (!res.ok) return

                const data = (await res.json()) as {
                    status?: string
                    transactionStatus?: string | null
                }

                if (!isMounted) return

                if (
                    data.status === 'ACCEPTED' ||
                    data.status === 'IN_PROGRESS' ||
                    data.status === 'SEARCHING'
                ) {
                    setStatusMessage('¡Pago confirmado! Ingresando a la sala de videollamada...')
                    router.replace(`/call/${appointmentId}`)
                    router.refresh()
                    return
                }

                if (data.status === 'CANCELLED' || data.transactionStatus === 'FAILED') {
                    router.replace(`/booking/payment?appointmentId=${appointmentId}&mp_status=failure`)
                    return
                }
            } catch (err) {
                console.warn('Error verificando estado de pago:', err)
            }

            if (isMounted && attempts >= maxAttempts) {
                setTimedOut(true)
            }
        }

        checkStatus()
        const interval = setInterval(checkStatus, 1500)

        return () => {
            isMounted = false
            clearInterval(interval)
        }
    }, [appointmentId, paymentId, router])

    return (
        <main className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950 p-4 text-white">
            <div className="w-full max-w-md rounded-3xl border border-slate-800 bg-slate-900 p-8 text-center shadow-2xl space-y-5">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400">
                    {timedOut ? (
                        <CheckCircle2 className="h-7 w-7" />
                    ) : (
                        <Loader2 className="h-7 w-7 animate-spin" />
                    )}
                </div>

                <div className="space-y-2">
                    <h1 className="text-xl font-bold text-slate-100">
                        {timedOut ? 'Acreditación en proceso' : 'Preparando tu consulta'}
                    </h1>
                    <p className="text-xs text-slate-400 leading-relaxed">{statusMessage}</p>
                </div>

                <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-800 bg-slate-950/70 px-4 py-3 text-[11px] text-slate-300">
                    <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
                    <span>Ingresarás automáticamente apenas se acredite el pago.</span>
                </div>

                {timedOut && (
                    <div className="flex flex-col gap-2 pt-2">
                        <button
                            type="button"
                            onClick={() => router.refresh()}
                            className="w-full rounded-xl bg-emerald-700 hover:bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white cursor-pointer"
                        >
                            Volver a comprobar ahora
                        </button>
                        <Link
                            href="/appointments"
                            className="text-xs text-slate-400 hover:text-slate-200 underline underline-offset-2"
                        >
                            Ver mis consultas
                        </Link>
                    </div>
                )}
            </div>
        </main>
    )
}
