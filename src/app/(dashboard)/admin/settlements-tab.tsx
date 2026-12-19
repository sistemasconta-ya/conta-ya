'use client'

import { useMemo, useState } from 'react'
import {
    Check,
    CheckCircle2,
    Clock,
    Copy,
    DollarSign,
    Loader2,
    RefreshCw,
    Search,
    TrendingUp,
    Wallet,
} from 'lucide-react'
import type {
    AdminSettlementItem,
    AdminSettlementsResponse,
    AdminSettlementsSummary,
} from '@/lib/settlements'
import { formatCurrencyExact, formatDate, formatShortDate } from '@/lib/utils'

interface SettlementsTabProps {
    initialSettlements: AdminSettlementItem[]
    initialSummary: AdminSettlementsSummary
}

export default function SettlementsTab({
    initialSettlements,
    initialSummary,
}: SettlementsTabProps) {
    const [settlements, setSettlements] = useState<AdminSettlementItem[]>(initialSettlements)
    const [summary, setSummary] = useState<AdminSettlementsSummary>(initialSummary)
    const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'released'>('all')
    const [searchQuery, setSearchQuery] = useState('')
    const [syncing, setSyncing] = useState(false)
    const [syncMessage, setSyncMessage] = useState<{
        type: 'success' | 'error'
        text: string
    } | null>(null)
    const [copiedId, setCopiedId] = useState<string | null>(null)

    const filteredSettlements = useMemo(() => {
        const q = searchQuery.trim().toLowerCase()
        return settlements.filter((item) => {
            if (statusFilter === 'pending' && item.moneyReleaseStatus !== 'pending') {
                return false
            }
            if (statusFilter === 'released' && item.moneyReleaseStatus !== 'released') {
                return false
            }
            if (!q) return true

            return (
                item.professionalName.toLowerCase().includes(q) ||
                item.professionalEmail.toLowerCase().includes(q) ||
                item.patientName.toLowerCase().includes(q) ||
                item.patientEmail.toLowerCase().includes(q) ||
                (item.mpPaymentId && item.mpPaymentId.toLowerCase().includes(q)) ||
                item.appointmentId.toLowerCase().includes(q)
            )
        })
    }, [settlements, statusFilter, searchQuery])

    const handleSyncNow = async () => {
        if (syncing) return
        setSyncing(true)
        setSyncMessage(null)

        try {
            const res = await fetch('/api/admin/settlements', {
                method: 'POST',
                cache: 'no-store',
            })
            const data = (await res.json()) as AdminSettlementsResponse & { error?: string }

            if (!res.ok) {
                setSyncMessage({
                    type: 'error',
                    text: data.error || 'No se pudo sincronizar con Mercado Pago.',
                })
                return
            }

            setSettlements(data.settlements)
            setSummary(data.summary)
            setSyncMessage({
                type: 'success',
                text: `Sincronización completada (${data.summary.syncedCount} pagos verificados en Mercado Pago).`,
            })
        } catch (err) {
            console.error('Error sincronizando liquidaciones:', err)
            setSyncMessage({
                type: 'error',
                text: 'Error de red al consultar Mercado Pago.',
            })
        } finally {
            setSyncing(false)
        }
    }

    const handleCopyPaymentId = async (id: string) => {
        try {
            await navigator.clipboard.writeText(id)
            setCopiedId(id)
            window.setTimeout(() => setCopiedId(null), 1800)
        } catch {
            // ignorar si el portapapeles no está disponible
        }
    }

    return (
        <div className="space-y-6">
            {/* 4 KPIs Superiores */}
            <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white border border-slate-200/80 rounded-3xl p-5 shadow-sm">
                    <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
                        <span>Volumen Bruto Procesado</span>
                        <DollarSign className="w-4 h-4 text-slate-700" />
                    </div>
                    <p className="mt-2 text-2xl font-black text-slate-900">
                        {formatCurrencyExact(summary.totalGrossVolume)}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500">
                        {summary.pendingCount + summary.releasedCount} consultas cobradas
                    </p>
                </div>

                <div className="bg-white border border-emerald-200/80 rounded-3xl p-5 shadow-sm">
                    <div className="flex items-center justify-between text-xs text-emerald-800 font-semibold">
                        <span>Ingresos Conta YA! (30%)</span>
                        <TrendingUp className="w-4 h-4 text-emerald-700" />
                    </div>
                    <p className="mt-2 text-2xl font-black text-emerald-900">
                        {formatCurrencyExact(summary.totalPlatformFee)}
                    </p>
                    <p className="mt-1 text-[11px] text-emerald-700">
                        Total acumulado de comisiones marketplace
                    </p>
                </div>

                <div className="bg-white border border-amber-200/80 rounded-3xl p-5 shadow-sm">
                    <div className="flex items-center justify-between text-xs text-amber-800 font-semibold">
                        <span>Comisiones Por Liberar</span>
                        <Clock className="w-4 h-4 text-amber-600" />
                    </div>
                    <p className="mt-2 text-2xl font-black text-amber-900">
                        {formatCurrencyExact(summary.pendingReleasePlatformFee)}
                    </p>
                    <p className="mt-1 text-[11px] text-amber-700">
                        {summary.nextReleaseDate
                            ? `Próxima liberación: ${formatShortDate(summary.nextReleaseDate)}`
                            : `${summary.pendingCount} operaciones retenidas en MP`}
                    </p>
                </div>

                <div className="bg-white border border-sky-200/80 rounded-3xl p-5 shadow-sm">
                    <div className="flex items-center justify-between text-xs text-sky-800 font-semibold">
                        <span>Comisiones Disponibles</span>
                        <Wallet className="w-4 h-4 text-[#009EE3]" />
                    </div>
                    <p className="mt-2 text-2xl font-black text-sky-900">
                        {formatCurrencyExact(summary.releasedPlatformFee)}
                    </p>
                    <p className="mt-1 text-[11px] text-sky-700">
                        {summary.releasedCount} operaciones ya liberadas en MP
                    </p>
                </div>
            </section>

            {/* Barra de Filtros, Buscador y Sincronización */}
            <section className="bg-white border border-slate-200/80 rounded-3xl p-6 shadow-sm space-y-5">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div>
                        <h2 className="text-lg font-bold text-slate-900">
                            Detalle de Liquidaciones e Ingresos
                        </h2>
                        <p className="text-xs text-slate-500 mt-0.5">
                            Seguimiento en tiempo real del split 70/30, comisiones de pasarela y fechas de liberación en Mercado Pago.
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                        <div className="relative">
                            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                            <input
                                type="text"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                placeholder="Profesional, consultante o ID MP..."
                                className="w-full sm:w-64 bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-emerald-900"
                            />
                        </div>

                        <div className="flex items-center gap-1.5">
                            {(
                                [
                                    { key: 'all', label: 'Todos' },
                                    { key: 'pending', label: `Por liberar (${summary.pendingCount})` },
                                    { key: 'released', label: `Liberado (${summary.releasedCount})` },
                                ] as const
                            ).map((tab) => (
                                <button
                                    key={tab.key}
                                    type="button"
                                    onClick={() => setStatusFilter(tab.key)}
                                    className={`px-3 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                                        statusFilter === tab.key
                                            ? 'bg-emerald-900 text-white'
                                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                                    }`}
                                >
                                    {tab.label}
                                </button>
                            ))}
                        </div>

                        <button
                            type="button"
                            onClick={handleSyncNow}
                            disabled={syncing}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-[#009EE3] hover:bg-[#008ED0] text-white text-xs font-bold px-4 py-2 shadow-sm transition-colors cursor-pointer disabled:opacity-55"
                        >
                            {syncing ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                                <RefreshCw className="w-3.5 h-3.5" />
                            )}
                            {syncing ? 'Sincronizando...' : 'Sincronizar ahora'}
                        </button>
                    </div>
                </div>

                {syncMessage && (
                    <div
                        role="status"
                        className={`p-3.5 rounded-2xl border text-xs font-semibold flex items-center gap-2 ${
                            syncMessage.type === 'success'
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                                : 'bg-rose-50 border-rose-200 text-rose-800'
                        }`}
                    >
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>{syncMessage.text}</span>
                    </div>
                )}

                {filteredSettlements.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-10 text-center text-xs text-slate-500">
                        No hay operaciones registradas que coincidan con los filtros seleccionados.
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[880px] text-left border-collapse">
                            <thead>
                                <tr className="border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                    <th className="py-3 pr-4">Fecha y ID MP</th>
                                    <th className="py-3 pr-4">Profesional / Consultante</th>
                                    <th className="py-3 pr-4 text-right">Total Abonado</th>
                                    <th className="py-3 pr-4 text-right">Comisión Conta YA! (30%)</th>
                                    <th className="py-3 pr-4 text-right">Neto Profesional</th>
                                    <th className="py-3 text-right">Estado Liberación MP</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 text-xs">
                                {filteredSettlements.map((item) => {
                                    const hasDeductionInfo =
                                        item.mpProcessingFee > 0 || item.mpTaxWithholding > 0

                                    return (
                                        <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                                            <td className="py-4 pr-4 align-top">
                                                <p className="font-semibold text-slate-800">
                                                    {formatDate(item.createdAt)}
                                                </p>
                                                {item.mpPaymentId ? (
                                                    <button
                                                        type="button"
                                                        onClick={() => handleCopyPaymentId(item.mpPaymentId!)}
                                                        title="Copiar ID de pago Mercado Pago"
                                                        className="mt-1 inline-flex items-center gap-1 rounded-md bg-slate-100 hover:bg-slate-200 px-2 py-0.5 font-mono text-[11px] text-slate-700 cursor-pointer"
                                                    >
                                                        <span>#{item.mpPaymentId}</span>
                                                        {copiedId === item.mpPaymentId ? (
                                                            <Check className="w-3 h-3 text-emerald-700" />
                                                        ) : (
                                                            <Copy className="w-3 h-3 text-slate-400" />
                                                        )}
                                                    </button>
                                                ) : (
                                                    <span className="mt-1 inline-block text-[11px] text-slate-400">
                                                        Sin ID MP
                                                    </span>
                                                )}
                                            </td>

                                            <td className="py-4 pr-4 align-top">
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    <p className="font-bold text-slate-900">
                                                        {item.professionalName}
                                                    </p>
                                                    <span
                                                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                                            item.type === 'EXTENSION'
                                                                ? 'bg-sky-50 text-sky-800 border-sky-200'
                                                                : 'bg-slate-100 text-slate-600 border-slate-200'
                                                        }`}
                                                    >
                                                        {item.type === 'EXTENSION' ? 'Extensión +20m' : 'Sesión inicial'}
                                                    </span>
                                                </div>
                                                <p className="mt-0.5 text-[11px] text-slate-500">
                                                    {item.professionalSpecialty} · Consultante:{' '}
                                                    <span className="font-medium text-slate-700">{item.patientName}</span>
                                                </p>
                                            </td>

                                            <td className="py-4 pr-4 align-top text-right font-bold text-slate-900 whitespace-nowrap">
                                                {formatCurrencyExact(item.amountTotal)}
                                            </td>

                                            <td className="py-4 pr-4 align-top text-right whitespace-nowrap">
                                                <span className="inline-flex items-center rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1 font-extrabold text-emerald-800">
                                                    {formatCurrencyExact(item.platformFee)}
                                                </span>
                                            </td>

                                            <td className="py-4 pr-4 align-top text-right">
                                                <p className="font-bold text-slate-900 whitespace-nowrap">
                                                    {formatCurrencyExact(item.professionalPayout)}
                                                </p>
                                                {hasDeductionInfo && (
                                                    <p
                                                        className="mt-0.5 text-[10px] text-slate-500"
                                                        title="Descuentos aplicados por Mercado Pago sobre el vendedor"
                                                    >
                                                        {item.mpProcessingFee > 0 &&
                                                            `MP: -${formatCurrencyExact(item.mpProcessingFee)}`}
                                                        {item.mpProcessingFee > 0 &&
                                                            item.mpTaxWithholding > 0 &&
                                                            ' · '}
                                                        {item.mpTaxWithholding > 0 &&
                                                            `Imp/SIRTAC: -${formatCurrencyExact(item.mpTaxWithholding)}`}
                                                    </p>
                                                )}
                                            </td>

                                            <td className="py-4 align-top text-right whitespace-nowrap">
                                                {item.status === 'REFUNDED' ? (
                                                    <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-[11px] font-bold text-rose-700">
                                                        Reembolsado
                                                    </span>
                                                ) : item.moneyReleaseStatus === 'released' ? (
                                                    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-bold text-emerald-800">
                                                        <CheckCircle2 className="w-3.5 h-3.5" />
                                                        Disponible
                                                    </span>
                                                ) : (
                                                    <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-[11px] font-bold text-amber-800">
                                                        <Clock className="w-3.5 h-3.5" />
                                                        Por liberar
                                                        {item.moneyReleaseDate
                                                            ? ` · ${formatShortDate(item.moneyReleaseDate)}`
                                                            : ''}
                                                    </span>
                                                )}
                                            </td>
                                        </tr>
                                    )
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </section>
        </div>
    )
}
