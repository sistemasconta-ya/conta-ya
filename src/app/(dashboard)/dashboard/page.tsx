import { auth, currentUser } from '@clerk/nextjs/server'
import { redirect } from 'next/navigation'
import { prisma } from '@/lib/prisma'
import Link from 'next/link'
import {
    UserCheck,
    Stethoscope,
    User,
    Check,
    ChevronRight,
    ShieldCheck,
    Calendar,
    Clock,
    Video,
    Inbox,
    Search,
} from 'lucide-react'
import {
    ProfessionalPendingRequests,
    ActiveSessionsList,
    ProfessionalAvailabilityToggle,
} from './dashboard-actions-client'
import ProfessionalCategoryIcon from '@/components/shared/ProfessionalCategoryIcon'
import { PROFESSIONAL_CATEGORIES } from '@/components/shared/professional-categories'
import { formatCurrency } from '@/lib/utils'
import { resolveSessionPrice } from '@/lib/pricing'
import { getPlatformPricingConfig } from '@/lib/pricing-server'
import { isSuperAdminUser } from '@/lib/admin'
import { SlidersHorizontal } from 'lucide-react'

export default async function DashboardPage() {
    const { userId } = await auth()
    const user = await currentUser()

    if (!userId) {
        redirect('/sign-in')
    }

    // 1. Buscar o auto-crear perfil en Supabase/Prisma
    let profile = await prisma.profile.findUnique({
        where: { clerkId: userId },
        include: {
            professionalProfile: true,
        },
    })

    if (!profile && user) {
        const userEmail = user.emailAddresses[0]?.emailAddress || ''
        const fullName = `${user.firstName || ''} ${user.lastName || ''}`.trim() || 'Usuario'

        profile = await prisma.profile.create({
            data: {
                clerkId: userId,
                email: userEmail,
                fullName: fullName,
                role: 'PATIENT',
            },
            include: {
                professionalProfile: true,
            },
        })
    }

    if (!profile) {
        return (
            <div className="min-h-[70vh] text-slate-800 flex flex-col items-center justify-center p-6 text-center">
                <div className="w-12 h-12 border-4 border-emerald-900 border-t-transparent rounded-full animate-spin mb-4" />
                <h1 className="text-xl font-semibold text-slate-900">Configurando tu cuenta...</h1>
            </div>
        )
    }

    const isSuperAdmin = isSuperAdminUser(profile)
    const pricingConfig = await getPlatformPricingConfig()

    // 2. REDIRECCIÓN AUTOMÁTICA SEGÚN COMPLETITUD DE DATOS
    if (profile.role === 'PROFESSIONAL' && !profile.professionalProfile) {
        redirect('/onboarding/professional')
    }

    if (
        !isSuperAdmin &&
        profile.role === 'PATIENT' &&
        (!profile.documentId || !profile.phone || !profile.gender || !profile.birthday)
    ) {
        redirect('/profile')
    }

    // 3. CONSULTAS REALES EN BASE DE DATOS SEGÚN EL ROL
    // Cualquier usuario (incluso PROFESSIONAL o ADMIN) puede solicitar consultas como paciente/solicitante.
    const patientActiveAppointments = await prisma.appointment.findMany({
        where: {
            patientId: profile.id,
            status: { in: ['SEARCHING', 'ACCEPTED', 'IN_PROGRESS'] },
        },
        include: {
            professional: {
                select: {
                    fullName: true,
                    professionalProfile: {
                        select: {
                            specialty: true,
                        },
                    },
                },
            },
        },
        orderBy: { createdAt: 'desc' },
    })

    let professionalPendingAppointments: any[] = []
    let professionalActiveAppointments: any[] = []

    if (profile.role === 'PROFESSIONAL') {
        if (profile.professionalProfile?.verificationStatus === 'APPROVED') {
            // Only verified professionals can review unassigned patient requests (excluyendo solicitudes propias).
            professionalPendingAppointments = await prisma.appointment.findMany({
                where: {
                    patientId: { not: profile.id },
                    OR: [
                        { professionalId: profile.id, status: 'SEARCHING' },
                        { professionalId: null, status: 'SEARCHING' },
                    ],
                },
                include: {
                    patient: {
                        select: {
                            id: true,
                            fullName: true,
                            email: true,
                            phone: true,
                        },
                    },
                },
                orderBy: { createdAt: 'desc' },
            })
        }

        // Consultas aceptadas o en curso que atiende como profesional
        professionalActiveAppointments = await prisma.appointment.findMany({
            where: {
                professionalId: profile.id,
                status: { in: ['ACCEPTED', 'IN_PROGRESS'] },
            },
            include: {
                patient: {
                    select: {
                        id: true,
                        fullName: true,
                        email: true,
                        phone: true,
                    },
                },
            },
            orderBy: { updatedAt: 'desc' },
        })
    }

    return (
        <main className="p-6 md:p-12 max-w-4xl mx-auto space-y-8 bg-slate-50 text-slate-900 font-sans">
            {/* Encabezado General */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 pb-6">
                <div>
                    <div className="flex items-center gap-3 mb-1">
                        <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-slate-900">
                            Hola, <span className="text-emerald-900">{profile.fullName || 'Usuario'}</span>
                        </h1>
                        <span className="text-xs px-2.5 py-0.5 rounded-full bg-slate-200 text-slate-700 font-medium border border-slate-300">
                            {isSuperAdmin
                                ? 'Super Admin'
                                : profile.role === 'PROFESSIONAL'
                                ? 'Profesional'
                                : 'Paciente'}
                        </span>
                    </div>
                    <p className="text-slate-500 text-sm">{profile.email}</p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                    {isSuperAdmin && (
                        <Link
                            href="/admin"
                            className="inline-flex items-center gap-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold px-4 py-2.5 rounded-xl shadow-sm transition-colors"
                        >
                            <SlidersHorizontal className="w-4 h-4" />
                            Panel Super Admin
                        </Link>
                    )}

                    <Link
                        href="/appointments"
                        className="inline-flex items-center gap-2 bg-emerald-900 hover:bg-emerald-950 text-white text-xs font-semibold px-4 py-2.5 rounded-xl shadow-sm transition-colors"
                    >
                        <Calendar className="w-4 h-4" />
                        Mis Consultas
                    </Link>

                    {profile.role === 'PATIENT' ? (
                        <Link
                            href="/onboarding/professional"
                            className="inline-flex items-center gap-2 bg-white hover:bg-slate-100 text-slate-700 text-xs font-medium px-4 py-2.5 rounded-xl border border-slate-200 shadow-sm transition-colors"
                        >
                            <Stethoscope className="w-4 h-4 text-emerald-900" />
                            ¿Sos profesional? Registrate
                        </Link>
                    ) : (
                        <>
                            <Link
                                href="/professionals"
                                className="inline-flex items-center gap-2 bg-white hover:bg-slate-100 text-slate-700 text-xs font-medium px-4 py-2.5 rounded-xl border border-slate-200 shadow-sm transition-colors"
                            >
                                <Search className="w-4 h-4 text-emerald-900" />
                                Consultar Profesional
                            </Link>
                            <Link
                                href="/profile"
                                className="inline-flex items-center gap-2 bg-white hover:bg-slate-100 text-slate-700 text-xs font-medium px-4 py-2.5 rounded-xl border border-slate-200 shadow-sm transition-colors"
                            >
                                <User className="w-4 h-4 text-emerald-900" />
                                Editar Perfil
                            </Link>
                        </>
                    )}
                </div>
            </div>

            {/* ACCESO RÁPIDO SUPER ADMIN */}
            {isSuperAdmin && (
                <div className="bg-white border-2 border-emerald-900/20 shadow-sm p-5 sm:p-6 rounded-3xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-start gap-3.5">
                        <div className="w-11 h-11 rounded-2xl bg-emerald-900 text-white flex items-center justify-center shrink-0">
                            <SlidersHorizontal className="w-5 h-5" />
                        </div>
                        <div>
                            <h2 className="text-base font-bold text-slate-900">
                                Administración Global de Tarifas
                            </h2>
                            <p className="text-xs text-slate-500 mt-0.5">
                                Tarifa general vigente: <strong className="text-slate-900">{formatCurrency(pricingConfig.defaultSessionRate)}</strong> · Comisión plataforma: <strong className="text-slate-900">{pricingConfig.platformFeePercentage}%</strong>
                            </p>
                        </div>
                    </div>
                    <Link
                        href="/admin"
                        className="inline-flex items-center justify-center gap-2 bg-emerald-900 hover:bg-emerald-950 text-white text-xs font-bold px-5 py-2.5 rounded-xl shadow-sm transition-colors shrink-0"
                    >
                        Gestionar Tarifas
                        <ChevronRight className="w-4 h-4" />
                    </Link>
                </div>
            )}

            {/* VISTA PACIENTE */}
            {profile.role === 'PATIENT' && (
                <div className="space-y-6">
                    {/* Consultas activas del paciente */}
                    <ActiveSessionsList
                        sessions={patientActiveAppointments}
                        isProfessional={false}
                    />

                    {/* SELECCIÓN TIPO DE AYUDA */}
                    <div className="text-center space-y-1">
                        <h2 className="text-2xl font-bold text-slate-900 tracking-tight">
                            ¿Qué tipo de ayuda necesitás hoy?
                        </h2>
                        <p className="text-slate-500 text-sm">Elegí el tipo de especialista disponible en tiempo real</p>
                    </div>

                    <div className="space-y-3 max-w-xl mx-auto">
                        {PROFESSIONAL_CATEGORIES.map((category, index) => {
                            const isSelected = index === 0

                            return (
                                <Link
                                    key={category.type}
                                    href={`/professionals?type=${category.type}`}
                                    className={`group flex items-center justify-between rounded-2xl bg-white p-4 shadow-sm transition-all hover:shadow-md ${
                                        isSelected
                                            ? 'border-2 border-emerald-900/80'
                                            : 'border border-slate-200 hover:border-slate-300'
                                    }`}
                                >
                                    <div className="flex items-center gap-4">
                                        <div className={`flex h-12 w-12 items-center justify-center rounded-2xl border border-white/70 ${category.iconClass}`}>
                                            <ProfessionalCategoryIcon
                                                type={category.type}
                                                className="h-6 w-6"
                                            />
                                        </div>
                                        <div>
                                            <h3 className="text-sm font-bold text-slate-900">{category.title}</h3>
                                            <p className="text-xs text-slate-500">{category.description}</p>
                                        </div>
                                    </div>
                                    {isSelected ? (
                                        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-900 text-white">
                                            <Check className="h-4 w-4 stroke-[3]" />
                                        </span>
                                    ) : (
                                        <ChevronRight className="h-5 w-5 text-slate-400 transition-colors group-hover:text-slate-600" />
                                    )}
                                </Link>
                            )
                        })}
                    </div>

                    {/* Caja de Certificación Inferior */}
                    <div className="max-w-xl mx-auto p-4 rounded-2xl bg-emerald-50/70 border border-emerald-200/80 flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-emerald-100 flex items-center justify-center text-emerald-900 shrink-0">
                            <ShieldCheck className="w-6 h-6" />
                        </div>
                        <p className="text-xs font-medium text-emerald-950 leading-tight">
                            Todos los profesionales están verificados y matriculados.
                        </p>
                    </div>
                </div>
            )}

            {/* VISTA PROFESIONAL */}
            {profile.role === 'PROFESSIONAL' && profile.professionalProfile && (
                <div className="space-y-6">
                    {/* Consultas solicitadas por este profesional como paciente */}
                    <ActiveSessionsList
                        sessions={patientActiveAppointments}
                        isProfessional={false}
                    />

                    {/* Control de Disponibilidad en Tiempo Real (Uber-style) */}
                    <ProfessionalAvailabilityToggle
                        initialIsOnline={profile.professionalProfile.isOnline}
                        isMpConnected={Boolean(profile.professionalProfile.mpAccessToken)}
                    />

                    {/* Sesiones Activas / En Vivo del Profesional */}
                    <ActiveSessionsList
                        sessions={professionalActiveAppointments}
                        isProfessional={true}
                    />

                    {/* Solicitudes de Pacientes Entrantes (En Tiempo Real desde BD) */}
                    <div className="bg-white border border-slate-200/80 shadow-sm p-6 rounded-3xl space-y-4">
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-3">
                                <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center">
                                    <Inbox className="w-5 h-5" />
                                </div>
                                <div>
                                    <h3 className="font-bold text-slate-900 text-base">Solicitudes Entrantes de Pacientes</h3>
                                    <p className="text-xs text-slate-500">Pacientes esperando confirmación de consulta</p>
                                </div>
                            </div>
                            <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-amber-100 text-amber-900">
                                {professionalPendingAppointments.length} pendientes
                            </span>
                        </div>

                        <ProfessionalPendingRequests appointments={professionalPendingAppointments} />
                    </div>

                    {/* Tarjeta de Información Profesional */}
                    <div className="grid md:grid-cols-3 gap-6">
                        <div className="bg-white border border-slate-200/80 shadow-sm p-6 rounded-3xl md:col-span-2 space-y-4">
                            <div className="flex items-center justify-between">
                                <div className="flex items-center gap-3">
                                    <UserCheck className="w-6 h-6 text-emerald-900" />
                                    <h2 className="text-lg font-semibold text-slate-900">Datos Profesionales</h2>
                                </div>
                                <span className="text-xs px-3 py-1 rounded-full font-semibold border bg-emerald-50 text-emerald-800 border-emerald-200">
                                    {profile.professionalProfile.verificationStatus}
                                </span>
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs bg-slate-50 p-4 rounded-2xl border border-slate-200">
                                <div>
                                    <span className="text-slate-500 block">Especialidad</span>
                                    <strong className="text-slate-800 text-sm">{profile.professionalProfile.specialty}</strong>
                                </div>
                                <div>
                                    <span className="text-slate-500 block">Matrícula</span>
                                    <strong className="text-slate-800 text-sm">{profile.professionalProfile.licenseNumber}</strong>
                                </div>
                                <div>
                                    <span className="text-slate-500 block">Arancel general (30m)</span>
                                    <strong className="text-slate-800 text-sm">
                                        {formatCurrency(
                                            resolveSessionPrice(profile.professionalProfile.hourlyRate, {
                                                usesGlobalRate: profile.professionalProfile.usesGlobalRate,
                                                globalRate: pricingConfig.defaultSessionRate,
                                            })
                                        )}
                                    </strong>
                                    <span className="text-[11px] text-slate-500 block mt-0.5">
                                        Definido por Conta YA! ({100 - pricingConfig.platformFeePercentage}% profesional)
                                    </span>
                                </div>
                            </div>
                        </div>

                        <div className="bg-white border border-slate-200/80 shadow-sm p-6 rounded-3xl flex flex-col justify-between">
                            <div>
                                <h3 className="font-semibold text-sm mb-2 flex items-center gap-2 text-slate-900">
                                    <User className="w-4 h-4 text-emerald-900" /> Datos Personales
                                </h3>
                                <div className="space-y-1.5 text-xs text-slate-600">
                                    <p><strong className="text-slate-800">DNI:</strong> {profile.documentId || 'Sin registrar'}</p>
                                    <p><strong className="text-slate-800">Teléfono:</strong> {profile.phone || 'Sin registrar'}</p>
                                </div>
                            </div>
                            <Link
                                href="/profile"
                                className="mt-6 text-center bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium py-2.5 rounded-xl border border-slate-200 transition-colors block"
                            >
                                Editar Datos
                            </Link>
                        </div>
                    </div>
                </div>
            )}
        </main>
    )
}