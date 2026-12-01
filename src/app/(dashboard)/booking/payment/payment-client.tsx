'use client'

import { useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
    AlertCircle,
    ArrowLeft,
    Check,
    CreditCard,
    ExternalLink,
    Info,
    Loader2,
    ShieldCheck,
    UserRound,
} from 'lucide-react'
import { formatCurrency } from '@/lib/utils'

interface BookingPaymentClientProps {
    appointmentId: string
    durationMinutes: number
    mpStatus: string | null
    isMpReady: boolean
    professional: {
        fullName: string
        avatarUrl: string | null
        specialty: string
        hourlyRate: number
        isOnline: boolean
    }
}

export default function BookingPaymentClient({
    appointmentId,
    durationMinutes,
    mpStatus,
    isMpReady,
    professional,
}: BookingPaymentClientProps) {
    const router = useRouter()
    const [isCreatingPreference, setIsCreatingPreference] = useState(false)
    const [checkoutError, setCheckoutError] = useState<string | null>(
        mpStatus === 'failure'
            ? 'El pago en Mercado Pago no se completó o fue rechazado. Podés volver a intentarlo.'
            : null
    )

    const handlePayWithMercadoPago = async () => {
        if (!isMpReady || isCreatingPreference) return

        setIsCreatingPreference(true)
        setCheckoutError(null)

        try {
            const response = await fetch('/api/checkout/create-preference', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ appointmentId }),
            })

            const data = await response.json().catch(() => ({}))

            if (!response.ok) {
                setCheckoutError(
                    data.error || 'No se pudo iniciar el pago con Mercado Pago. Intentalo nuevamente.'
                )
                setIsCreatingPreference(false)
                return
            }

            const redirectUrl = data.initPoint || data.sandboxInitPoint
            if (!redirectUrl) {
                setCheckoutError('No se recibió el enlace de pago de Mercado Pago.')
                setIsCreatingPreference(false)
                return
            }

            window.location.href = redirectUrl
        } catch (error) {
            console.error('Error al iniciar Checkout Pro:', error)
            setCheckoutError('Error de conexión al iniciar el pago. Intentalo nuevamente.')
            setIsCreatingPreference(false)
        }
    }

    return (
        <main className="min-h-screen bg-background px-3 pb-8 pt-3 text-slate-900 sm:px-6 sm:py-8">
            <div className="mx-auto max-w-xl">
                <header className="mb-4 flex items-center gap-3">
                    <button
                        type="button"
                        onClick={() => router.push('/professionals')}
                        aria-label="Volver a profesionales"
                        className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-slate-700 transition hover:bg-white"
                    >
                        <ArrowLeft className="h-5 w-5" />
                    </button>
                    <h1 className="text-lg font-bold tracking-tight sm:text-xl">
                        Confirmá tu sesión
                    </h1>
                </header>

                <section className="mb-4 rounded-3xl border border-slate-100 bg-white p-4 shadow-sm sm:p-5">
                    <div className="flex items-center gap-3">
                        <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-800">
                            <UserRound className="h-7 w-7" aria-hidden="true" />
                        </span>
                        <div className="min-w-0 flex-1">
                            <h2 className="truncate text-sm font-bold sm:text-base">
                                {professional.specialty}
                            </h2>
                            <p className="mt-1 text-xs text-slate-500">
                                Sesión virtual de {durationMinutes} minutos
                            </p>
                        </div>
                        <div className="shrink-0 text-right">
                            <p className="text-base font-extrabold text-emerald-800 sm:text-lg">
                                {formatCurrency(professional.hourlyRate)}
                            </p>
                            <p className="text-[11px] text-slate-500">tarifa por sesión</p>
                        </div>
                    </div>
                </section>

                <section className="mb-4 rounded-3xl border border-slate-100 bg-white p-4 shadow-sm sm:p-5">
                    <h2 className="mb-3 text-sm font-bold">Profesional seleccionado</h2>
                    <div className="flex items-center gap-3">
                        {professional.avatarUrl ? (
                            <Image
                                src={professional.avatarUrl}
                                alt=""
                                width={52}
                                height={52}
                                unoptimized
                                className="h-[52px] w-[52px] shrink-0 rounded-full object-cover"
                            />
                        ) : (
                            <span className="flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                                <UserRound className="h-7 w-7" aria-hidden="true" />
                            </span>
                        )}
                        <div className="min-w-0">
                            <h3 className="truncate text-sm font-bold">{professional.fullName}</h3>
                            <p className="mt-0.5 truncate text-xs text-slate-500">
                                {professional.specialty}
                                {professional.isOnline ? ' · En línea' : ''}
                                {' · '}
                                {durationMinutes} minutos
                            </p>
                        </div>
                    </div>
                </section>

                <section className="mb-4 rounded-3xl border border-slate-100 bg-white p-4 shadow-sm sm:p-5">
                    <h2 className="mb-3 text-sm font-bold">Método de pago</h2>
                    <div className="flex items-center gap-3 rounded-2xl border-2 border-[#009EE3] bg-sky-50/40 px-3.5 py-3.5">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#009EE3] text-white">
                            <CreditCard className="h-5 w-5" aria-hidden="true" />
                        </span>
                        <div className="min-w-0 flex-1">
                            <p className="text-sm font-bold text-slate-900">Mercado Pago</p>
                            <p className="text-xs text-slate-600">
                                Tarjetas de crédito/débito, dinero en cuenta o transferencia
                            </p>
                        </div>
                        {isMpReady && (
                            <Check className="h-5 w-5 shrink-0 text-[#009EE3]" aria-hidden="true" />
                        )}
                    </div>

                    {!isMpReady && (
                        <div className="payment-warning mt-3 flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs leading-relaxed text-amber-950">
                            <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                            <p>
                                Este profesional todavía no completó la vinculación de su cuenta de Mercado Pago.
                                Por favor, elegí otro profesional disponible en la lista.
                            </p>
                        </div>
                    )}
                </section>

                {checkoutError && (
                    <div
                        role="alert"
                        className="mb-4 flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 p-3.5 text-xs leading-relaxed text-rose-800"
                    >
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>{checkoutError}</span>
                    </div>
                )}

                <div className="mb-4 flex items-start gap-2.5 rounded-2xl bg-sky-50 p-3.5 text-xs leading-relaxed text-slate-700">
                    <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-sky-800" aria-hidden="true" />
                    Una vez acreditado el pago en Mercado Pago, tu consulta queda confirmada para que el
                    profesional inicie la videollamada de {durationMinutes} minutos.
                </div>

                <button
                    type="button"
                    onClick={handlePayWithMercadoPago}
                    disabled={!isMpReady || isCreatingPreference}
                    className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#009EE3] px-5 py-3.5 text-sm font-extrabold text-white shadow-md shadow-[#009EE3]/25 transition hover:bg-[#008ED0] disabled:cursor-not-allowed disabled:opacity-55"
                >
                    {isCreatingPreference ? (
                        <>
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                            Redirigiendo a Mercado Pago...
                        </>
                    ) : isMpReady ? (
                        <>
                            <ExternalLink className="h-4 w-4" aria-hidden="true" />
                            Pagar {formatCurrency(professional.hourlyRate)} con Mercado Pago
                        </>
                    ) : (
                        <>
                            <CreditCard className="h-4 w-4" aria-hidden="true" />
                            Profesional sin Mercado Pago vinculado
                        </>
                    )}
                </button>

                <Link
                    href="/professionals"
                    className="mt-5 block text-center text-xs font-semibold text-emerald-800 underline-offset-4 hover:underline"
                >
                    Volver a profesionales
                </Link>
            </div>
        </main>
    )
}
