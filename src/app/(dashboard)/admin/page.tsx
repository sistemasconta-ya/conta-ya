import Link from 'next/link'
import { redirect } from 'next/navigation'
import { ShieldAlert, ArrowLeft } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { getCurrentUserAdminStatus } from '@/lib/admin'
import { getPlatformPricingConfig } from '@/lib/pricing-server'
import { getAdminSettlements } from '@/lib/settlements'
import { resolveSessionPrice } from '@/lib/pricing'
import AdminTariffsClient from './admin-client'

export const dynamic = 'force-dynamic'

interface SuperAdminPageProps {
    searchParams: Promise<{ tab?: string | string[] }>
}

export default async function SuperAdminPage({ searchParams }: SuperAdminPageProps) {
    const { userId, profile, isSuperAdmin } = await getCurrentUserAdminStatus()

    if (!userId) {
        redirect('/sign-in')
    }

    const params = await searchParams
    const tabParam = Array.isArray(params.tab) ? params.tab[0] : params.tab
    const initialTab = tabParam === 'settlements' ? 'settlements' : 'tariffs'

    if (!isSuperAdmin) {
        return (
            <main className="min-h-[75vh] bg-slate-50 px-4 py-12 flex items-center justify-center">
                <div className="max-w-md w-full bg-white border border-slate-200 rounded-3xl p-8 text-center shadow-sm space-y-4">
                    <div className="w-12 h-12 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 flex items-center justify-center mx-auto">
                        <ShieldAlert className="w-6 h-6" />
                    </div>
                    <h1 className="text-xl font-bold text-slate-900">Acceso restringido</h1>
                    <p className="text-xs text-slate-600 leading-relaxed">
                        Esta sección es exclusiva para administradores de <strong>Conta YA!</strong>.
                        Tu cuenta actual (<span className="font-mono">{profile?.email}</span>) no tiene rol de Super Admin.
                    </p>
                    <Link
                        href="/dashboard"
                        className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-900 hover:bg-emerald-950 text-white text-xs font-semibold px-5 py-2.5 transition-colors"
                    >
                        <ArrowLeft className="w-4 h-4" /> Volver al Panel
                    </Link>
                </div>
            </main>
        )
    }

    const [pricingConfig, professionals, settlementsData] = await Promise.all([
        getPlatformPricingConfig(),
        prisma.professionalProfile.findMany({
            include: {
                profile: {
                    select: {
                        id: true,
                        fullName: true,
                        email: true,
                        phone: true,
                    },
                },
            },
            orderBy: [
                { usesGlobalRate: 'asc' },
                { createdAt: 'desc' },
            ],
        }),
        getAdminSettlements({ forceSync: false }),
    ])

    const serializedProfessionals = professionals.map((pro) => ({
        id: pro.id,
        profileId: pro.profileId,
        fullName: pro.profile.fullName || 'Profesional',
        email: pro.profile.email,
        specialty: pro.specialty,
        licenseNumber: pro.licenseNumber,
        verificationStatus: pro.verificationStatus,
        isOnline: pro.isOnline,
        isMpConnected: Boolean(pro.mpAccessToken),
        usesGlobalRate: pro.usesGlobalRate,
        storedRate: Number(pro.hourlyRate),
        effectiveRate: resolveSessionPrice(pro.hourlyRate, {
            usesGlobalRate: pro.usesGlobalRate,
            globalRate: pricingConfig.defaultSessionRate,
        }),
    }))

    return (
        <AdminTariffsClient
            initialGlobalRate={pricingConfig.defaultSessionRate}
            initialPlatformFeePct={pricingConfig.platformFeePercentage}
            professionals={serializedProfessionals}
            initialSettlements={settlementsData.settlements}
            initialSettlementsSummary={settlementsData.summary}
            initialTab={initialTab}
        />
    )
}
