'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import {
    ArrowLeft,
    CheckCircle2,
    DollarSign,
    Globe,
    Loader2,
    Percent,
    RotateCcw,
    Save,
    Search,
    ShieldCheck,
    SlidersHorizontal,
    UserCheck,
    Users,
    Wallet,
} from 'lucide-react'
import {
    updateGlobalPricingAction,
    updateProfessionalRateAction,
} from '@/actions/admin'
import { calculateMarketplaceSplit } from '@/lib/pricing'
import type { AdminSettlementItem, AdminSettlementsSummary } from '@/lib/settlements'
import { formatCurrency } from '@/lib/utils'
import SettlementsTab from './settlements-tab'

export interface AdminProfessionalRow {
    id: string
    profileId: string
    fullName: string
    email: string
    specialty: string
    licenseNumber: string
    verificationStatus: 'PENDING' | 'APPROVED' | 'REJECTED'
    isOnline: boolean
    isMpConnected: boolean
    usesGlobalRate: boolean
    storedRate: number
    effectiveRate: number
}

interface AdminTariffsClientProps {
    initialGlobalRate: number
    initialPlatformFeePct: number
    professionals: AdminProfessionalRow[]
    initialSettlements: AdminSettlementItem[]
    initialSettlementsSummary: AdminSettlementsSummary
    initialTab?: 'tariffs' | 'settlements'
}

export default function AdminTariffsClient({
    initialGlobalRate,
    initialPlatformFeePct,
    professionals,
    initialSettlements,
    initialSettlementsSummary,
    initialTab = 'tariffs',
}: AdminTariffsClientProps) {
    const router = useRouter()
    const [activeTab, setActiveTab] = useState<'tariffs' | 'settlements'>(initialTab)

    // Estado de configuración global
    const [globalRateInput, setGlobalRateInput] = useState(String(initialGlobalRate))
    const [platformFeeInput, setPlatformFeeInput] = useState(String(initialPlatformFeePct))
    const [overrideCustomRates, setOverrideCustomRates] = useState(false)
    const [savingGlobal, setSavingGlobal] = useState(false)
    const [globalFeedback, setGlobalFeedback] = useState<{
        type: 'success' | 'error'
        text: string
    } | null>(null)

    // Estado por profesional
    const [searchQuery, setSearchQuery] = useState('')
    const [modeFilter, setModeFilter] = useState<'all' | 'global' | 'custom'>('all')
    const [rowInputs, setRowInputs] = useState<Record<string, string>>(() => {
        const init: Record<string, string> = {}
        for (const pro of professionals) {
            init[pro.id] = String(pro.effectiveRate)
        }
        return init
    })
    const [savingRowId, setSavingRowId] = useState<string | null>(null)
    const [rowFeedback, setRowFeedback] = useState<
        Record<string, { type: 'success' | 'error'; text: string }>
    >({})

    const previewRate = Number(globalRateInput) || 0
    const previewPct = Number(platformFeeInput)
    const previewSplit = calculateMarketplaceSplit(
        previewRate > 0 ? previewRate : 0,
        Number.isFinite(previewPct) ? previewPct : initialPlatformFeePct
    )

    const stats = useMemo(() => {
        const globalCount = professionals.filter((p) => p.usesGlobalRate).length
        const customCount = professionals.length - globalCount
        const mpConnectedCount = professionals.filter((p) => p.isMpConnected).length
        return { globalCount, customCount, mpConnectedCount }
    }, [professionals])

    const filteredProfessionals = useMemo(() => {
        const q = searchQuery.trim().toLowerCase()
        return professionals.filter((pro) => {
            if (modeFilter === 'global' && !pro.usesGlobalRate) return false
            if (modeFilter === 'custom' && pro.usesGlobalRate) return false
            if (!q) return true
            return (
                pro.fullName.toLowerCase().includes(q) ||
                pro.email.toLowerCase().includes(q) ||
                pro.specialty.toLowerCase().includes(q) ||
                pro.licenseNumber.toLowerCase().includes(q)
            )
        })
    }, [professionals, searchQuery, modeFilter])

    const handleSaveGlobal = async (e: React.FormEvent) => {
        e.preventDefault()
        setSavingGlobal(true)
        setGlobalFeedback(null)

        try {
            const result = await updateGlobalPricingAction({
                defaultSessionRate: Number(globalRateInput),
                platformFeePercentage: Number(platformFeeInput),
                overrideCustomRates,
            })

            if (result.error) {
                setGlobalFeedback({ type: 'error', text: result.error })
            } else {
                setGlobalFeedback({
                    type: 'success',
                    text: result.message || 'Tarifa global guardada.',
                })
                // Sincronizar inputs locales de quienes usan global (o todos si override)
                const nextRateStr = String(Math.round(Number(globalRateInput) * 100) / 100)
                setRowInputs((prev) => {
                    const updated = { ...prev }
                    for (const pro of professionals) {
                        if (overrideCustomRates || pro.usesGlobalRate) {
                            updated[pro.id] = nextRateStr
                        }
                    }
                    return updated
                })
                setOverrideCustomRates(false)
                router.refresh()
            }
        } catch (err) {
            console.error(err)
            setGlobalFeedback({ type: 'error', text: 'Error al guardar la tarifa global.' })
        } finally {
            setSavingGlobal(false)
        }
    }

    const handleSaveProfessionalRate = async (proId: string) => {
        setSavingRowId(proId)
        setRowFeedback((prev) => {
            const copy = { ...prev }
            delete copy[proId]
            return copy
        })

        try {
            const result = await updateProfessionalRateAction({
                professionalProfileId: proId,
                mode: 'CUSTOM',
                customRate: Number(rowInputs[proId]),
            })

            if (result.error) {
                setRowFeedback((prev) => ({
                    ...prev,
                    [proId]: { type: 'error', text: result.error! },
                }))
            } else {
                setRowFeedback((prev) => ({
                    ...prev,
                    [proId]: {
                        type: 'success',
                        text: result.message || 'Tarifa actualizada.',
                    },
                }))
                router.refresh()
            }
        } catch (err) {
            console.error(err)
            setRowFeedback((prev) => ({
                ...prev,
                [proId]: { type: 'error', text: 'Error al guardar tarifa.' },
            }))
        } finally {
            setSavingRowId(null)
        }
    }

    const handleResetToGlobal = async (proId: string) => {
        setSavingRowId(proId)
        setRowFeedback((prev) => {
            const copy = { ...prev }
            delete copy[proId]
            return copy
        })

        try {
            const result = await updateProfessionalRateAction({
                professionalProfileId: proId,
                mode: 'GLOBAL',
            })

            if (result.error) {
                setRowFeedback((prev) => ({
                    ...prev,
                    [proId]: { type: 'error', text: result.error! },
                }))
            } else {
                setRowInputs((prev) => ({
                    ...prev,
                    [proId]: String(Number(globalRateInput) || initialGlobalRate),
                }))
                setRowFeedback((prev) => ({
                    ...prev,
                    [proId]: {
                        type: 'success',
                        text: result.message || 'Restablecido a tarifa global.',
                    },
                }))
                router.refresh()
            }
        } catch (err) {
            console.error(err)
            setRowFeedback((prev) => ({
                ...prev,
                [proId]: { type: 'error', text: 'Error al restablecer.' },
            }))
        } finally {
            setSavingRowId(null)
        }
    }

    return (
        <main className="min-h-screen bg-slate-50 px-4 py-6 sm:px-6 md:px-10 md:py-10 text-slate-900">
            <div className="mx-auto max-w-6xl space-y-8">
                {/* Cabecera */}
                <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-6">
                    <div>
                        <Link
                            href="/dashboard"
                            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-800 mb-2"
                        >
                            <ArrowLeft className="w-3.5 h-3.5" /> Volver al Panel
                        </Link>
                        <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-2xl bg-emerald-900 text-white flex items-center justify-center shadow-sm">
                                <SlidersHorizontal className="w-5 h-5" />
                            </div>
                            <div>
                                <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
                                    Panel Super Admin
                                </h1>
                                <p className="text-xs text-slate-500">
                                    Gestioná tarifas de Conta YA!, split del marketplace y liquidaciones en Mercado Pago.
                                </p>
                            </div>
                        </div>
                    </div>

                    <div className="inline-flex items-center gap-2 rounded-2xl bg-emerald-50 border border-emerald-200 px-4 py-2 text-xs font-bold text-emerald-900 self-start sm:self-auto">
                        <ShieldCheck className="w-4 h-4" /> Control Centralizado Conta YA!
                    </div>
                </header>

                {/* Pestañas principales de /admin */}
                <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-4">
                    <button
                        type="button"
                        onClick={() => setActiveTab('tariffs')}
                        className={`inline-flex items-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-bold transition-all cursor-pointer ${
                            activeTab === 'tariffs'
                                ? 'bg-emerald-900 text-white shadow-sm'
                                : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
                        }`}
                    >
                        <SlidersHorizontal className="w-4 h-4" />
                        Tarifas Globales y Profesionales
                    </button>

                    <button
                        type="button"
                        onClick={() => setActiveTab('settlements')}
                        className={`inline-flex items-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-bold transition-all cursor-pointer ${
                            activeTab === 'settlements'
                                ? 'bg-emerald-900 text-white shadow-sm'
                                : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
                        }`}
                    >
                        <Wallet className="w-4 h-4" />
                        Liquidaciones / Ingresos
                        {initialSettlementsSummary.pendingCount > 0 && (
                            <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                                    activeTab === 'settlements'
                                        ? 'bg-amber-400 text-slate-950'
                                        : 'bg-amber-100 text-amber-900'
                                }`}
                            >
                                {initialSettlementsSummary.pendingCount} por liberar
                            </span>
                        )}
                    </button>
                </div>

                {activeTab === 'settlements' ? (
                    <SettlementsTab
                        initialSettlements={initialSettlements}
                        initialSummary={initialSettlementsSummary}
                    />
                ) : (
                    <>
                        {/* Resumen KPIs */}
                <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="bg-white border border-slate-200/80 rounded-3xl p-5 shadow-sm">
                        <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
                            <span>Tarifa Global Vigente</span>
                            <Globe className="w-4 h-4 text-emerald-800" />
                        </div>
                        <p className="mt-2 text-2xl font-black text-slate-900">
                            {formatCurrency(initialGlobalRate)}
                        </p>
                        <p className="mt-1 text-[11px] text-slate-500">
                            Sesión estándar de 30 minutos
                        </p>
                    </div>

                    <div className="bg-white border border-slate-200/80 rounded-3xl p-5 shadow-sm">
                        <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
                            <span>Split Marketplace</span>
                            <Percent className="w-4 h-4 text-emerald-800" />
                        </div>
                        <p className="mt-2 text-2xl font-black text-slate-900">
                            {100 - initialPlatformFeePct}% / {initialPlatformFeePct}%
                        </p>
                        <p className="mt-1 text-[11px] text-slate-500">
                            Profesional (asume comisión MP) / Conta YA!
                        </p>
                    </div>

                    <div className="bg-white border border-slate-200/80 rounded-3xl p-5 shadow-sm">
                        <div className="flex items-center justify-between text-xs text-slate-500 font-semibold">
                            <span>Profesionales Registrados</span>
                            <Users className="w-4 h-4 text-emerald-800" />
                        </div>
                        <p className="mt-2 text-2xl font-black text-slate-900">
                            {professionals.length}
                        </p>
                        <p className="mt-1 text-[11px] text-slate-500">
                            {stats.globalCount} con tarifa global · {stats.customCount} personalizada · {stats.mpConnectedCount} con MP
                        </p>
                    </div>
                </section>

                {/* Bloque 1: Configuración Global */}
                <section className="bg-white border border-slate-200/80 rounded-3xl p-6 shadow-sm space-y-5">
                    <div className="flex items-start justify-between gap-4">
                        <div>
                            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                                <Globe className="w-5 h-5 text-emerald-900" />
                                Tarifa Global y Comisión de Plataforma
                            </h2>
                            <p className="text-xs text-slate-500 mt-1">
                                Todos los profesionales sin tarifa personalizada cobrarán automáticamente este valor por sesión.
                            </p>
                        </div>
                    </div>

                    {globalFeedback && (
                        <div
                            role="alert"
                            className={`p-3.5 rounded-2xl border text-xs font-semibold flex items-center gap-2 ${
                                globalFeedback.type === 'success'
                                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                                    : 'bg-rose-50 border-rose-200 text-rose-800'
                            }`}
                        >
                            <CheckCircle2 className="w-4 h-4 shrink-0" />
                            <span>{globalFeedback.text}</span>
                        </div>
                    )}

                    <form onSubmit={handleSaveGlobal} className="space-y-5">
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                            <div>
                                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                                    Tarifa general por consulta (ARS)
                                </label>
                                <div className="relative">
                                    <DollarSign className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                                    <input
                                        type="number"
                                        min={100}
                                        max={10000000}
                                        step={100}
                                        required
                                        value={globalRateInput}
                                        onChange={(e) => setGlobalRateInput(e.target.value)}
                                        className="w-full bg-slate-50 border border-slate-200 rounded-2xl pl-9 pr-4 py-3 text-sm font-bold text-slate-900 focus:outline-none focus:border-emerald-900 focus:ring-1 focus:ring-emerald-900"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                                    Comisión Conta YA! (%)
                                </label>
                                <div className="relative">
                                    <Percent className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                                    <input
                                        type="number"
                                        min={0}
                                        max={100}
                                        step={0.5}
                                        required
                                        value={platformFeeInput}
                                        onChange={(e) => setPlatformFeeInput(e.target.value)}
                                        className="w-full bg-slate-50 border border-slate-200 rounded-2xl pl-9 pr-4 py-3 text-sm font-bold text-slate-900 focus:outline-none focus:border-emerald-900 focus:ring-1 focus:ring-emerald-900"
                                    />
                                </div>
                            </div>

                            {/* Vista previa en vivo del Split */}
                            <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3.5 flex flex-col justify-center">
                                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                    Vista previa del Split
                                </span>
                                <div className="mt-1.5 flex items-center justify-between text-xs">
                                    <span className="text-slate-600">Conta YA! ({previewSplit.platformFeePercentage}%):</span>
                                    <strong className="text-emerald-900">{formatCurrency(previewSplit.marketplaceFee)}</strong>
                                </div>
                                <div className="mt-0.5 flex items-center justify-between text-xs">
                                    <span className="text-slate-600">Profesional ({100 - previewSplit.platformFeePercentage}% bruto):</span>
                                    <strong className="text-slate-900">{formatCurrency(previewSplit.professionalGrossPayout)}</strong>
                                </div>
                                <span className="mt-1 text-[10px] text-slate-400">
                                    MP descuenta su comisión del monto del profesional.
                                </span>
                            </div>
                        </div>

                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2 border-t border-slate-100">
                            <label className="inline-flex items-center gap-2.5 text-xs text-slate-700 cursor-pointer select-none">
                                <input
                                    type="checkbox"
                                    checked={overrideCustomRates}
                                    onChange={(e) => setOverrideCustomRates(e.target.checked)}
                                    className="h-4 w-4 rounded border-slate-300 text-emerald-900 focus:ring-emerald-900"
                                />
                                <span>
                                    Sobrescribir también a los profesionales que tienen tarifa personalizada ({stats.customCount})
                                </span>
                            </label>

                            <button
                                type="submit"
                                disabled={savingGlobal}
                                className="inline-flex items-center justify-center gap-2 rounded-2xl bg-emerald-900 hover:bg-emerald-950 text-white text-xs font-bold px-6 py-3 shadow-sm transition-all cursor-pointer disabled:opacity-50 shrink-0"
                            >
                                {savingGlobal ? (
                                    <>
                                        <Loader2 className="w-4 h-4 animate-spin" /> Guardando...
                                    </>
                                ) : (
                                    <>
                                        <Save className="w-4 h-4" /> Guardar Tarifa Global
                                    </>
                                )}
                            </button>
                        </div>
                    </form>
                </section>

                {/* Bloque 2: Tarifas por Profesional */}
                <section className="bg-white border border-slate-200/80 rounded-3xl p-6 shadow-sm space-y-5">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                        <div>
                            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                                <UserCheck className="w-5 h-5 text-emerald-900" />
                                Tarifas por Profesional
                            </h2>
                            <p className="text-xs text-slate-500 mt-0.5">
                                Los profesionales no pueden modificar sus tarifas desde su panel. Solo el Super Admin define excepciones.
                            </p>
                        </div>

                        <div className="flex flex-col sm:flex-row gap-2.5">
                            <div className="relative">
                                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                                <input
                                    type="text"
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    placeholder="Buscar profesional, matrícula..."
                                    className="w-full sm:w-64 bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-emerald-900"
                                />
                            </div>

                            <div className="flex items-center gap-1.5">
                                {(['all', 'global', 'custom'] as const).map((tab) => (
                                    <button
                                        key={tab}
                                        type="button"
                                        onClick={() => setModeFilter(tab)}
                                        className={`px-3 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                                            modeFilter === tab
                                                ? 'bg-emerald-900 text-white'
                                                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                                        }`}
                                    >
                                        {tab === 'all'
                                            ? 'Todos'
                                            : tab === 'global'
                                            ? 'Global'
                                            : 'Personalizada'}
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>

                    {filteredProfessionals.length === 0 ? (
                        <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-10 text-center text-xs text-slate-500">
                            No se encontraron profesionales con los filtros aplicados.
                        </div>
                    ) : (
                        <div className="divide-y divide-slate-100">
                            {filteredProfessionals.map((pro) => {
                                const feedback = rowFeedback[pro.id]
                                const isSaving = savingRowId === pro.id

                                return (
                                    <div
                                        key={pro.id}
                                        className="py-4 first:pt-2 last:pb-2 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                                    >
                                        <div className="space-y-1 min-w-0">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <h3 className="font-bold text-sm text-slate-900">
                                                    {pro.fullName}
                                                </h3>
                                                <span
                                                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                                        pro.usesGlobalRate
                                                            ? 'bg-slate-100 text-slate-700 border-slate-200'
                                                            : 'bg-violet-50 text-violet-800 border-violet-200'
                                                    }`}
                                                >
                                                    {pro.usesGlobalRate ? 'Tarifa Global' : 'Personalizada'}
                                                </span>
                                                <span
                                                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                                        pro.verificationStatus === 'APPROVED'
                                                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                                            : pro.verificationStatus === 'REJECTED'
                                                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                                                            : 'bg-amber-50 text-amber-800 border-amber-200'
                                                    }`}
                                                >
                                                    {pro.verificationStatus}
                                                </span>
                                                <span
                                                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                                        pro.isMpConnected
                                                            ? 'bg-sky-50 text-sky-800 border-sky-200'
                                                            : 'bg-slate-50 text-slate-500 border-slate-200'
                                                    }`}
                                                >
                                                    {pro.isMpConnected ? 'MP Vinculado' : 'Sin MP'}
                                                </span>
                                            </div>
                                            <p className="text-xs text-slate-500">
                                                {pro.specialty} · Matrícula {pro.licenseNumber} · {pro.email}
                                            </p>
                                            <p className="text-xs font-semibold text-emerald-800">
                                                Cobra actualmente: {formatCurrency(pro.effectiveRate)}
                                            </p>
                                            {feedback && (
                                                <p
                                                    className={`text-xs font-semibold ${
                                                        feedback.type === 'success'
                                                            ? 'text-emerald-700'
                                                            : 'text-rose-700'
                                                    }`}
                                                >
                                                    {feedback.text}
                                                </p>
                                            )}
                                        </div>

                                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                                            <div className="relative w-36">
                                                <DollarSign className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                                                <input
                                                    type="number"
                                                    min={100}
                                                    max={10000000}
                                                    step={100}
                                                    aria-label={`Tarifa para ${pro.fullName}`}
                                                    value={rowInputs[pro.id] ?? ''}
                                                    onChange={(e) =>
                                                        setRowInputs((prev) => ({
                                                            ...prev,
                                                            [pro.id]: e.target.value,
                                                        }))
                                                    }
                                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-8 pr-3 py-2 text-xs font-bold text-slate-900 focus:outline-none focus:border-emerald-900"
                                                />
                                            </div>

                                            <button
                                                type="button"
                                                disabled={isSaving}
                                                onClick={() => handleSaveProfessionalRate(pro.id)}
                                                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-900 hover:bg-emerald-950 text-white text-xs font-bold px-3.5 py-2 transition-colors cursor-pointer disabled:opacity-50"
                                            >
                                                {isSaving ? (
                                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                                ) : (
                                                    <Save className="w-3.5 h-3.5" />
                                                )}
                                                Guardar
                                            </button>

                                            {!pro.usesGlobalRate && (
                                                <button
                                                    type="button"
                                                    disabled={isSaving}
                                                    onClick={() => handleResetToGlobal(pro.id)}
                                                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-xs font-semibold px-3 py-2 transition-colors cursor-pointer disabled:opacity-50"
                                                >
                                                    <RotateCcw className="w-3.5 h-3.5" />
                                                    Usar Global
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                )
                            })}
                        </div>
                    )}
                </section>
                    </>
                )}
            </div>
        </main>
    )
}
