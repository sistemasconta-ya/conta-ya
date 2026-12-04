'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { UserButton } from '@clerk/nextjs'
import {
    LayoutDashboard,
    Search,
    User,
    Menu,
    X,
    Calendar,
    SlidersHorizontal,
    Video,
} from 'lucide-react'
import BrandLogo from '@/components/shared/BrandLogo'
import 'leaflet/dist/leaflet.css'

function playIncomingCallChime() {
    try {
        const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext })
                .webkitAudioContext
        if (!AudioCtx) return

        const ctx = new AudioCtx()
        const notes = [587.33, 880] // D5 -> A5
        notes.forEach((freq, idx) => {
            const osc = ctx.createOscillator()
            const gain = ctx.createGain()
            osc.type = 'sine'
            osc.frequency.value = freq
            const startAt = ctx.currentTime + idx * 0.14
            gain.gain.setValueAtTime(0.001, startAt)
            gain.gain.exponentialRampToValueAtTime(0.18, startAt + 0.02)
            gain.gain.exponentialRampToValueAtTime(0.001, startAt + 0.35)
            osc.connect(gain)
            gain.connect(ctx.destination)
            osc.start(startAt)
            osc.stop(startAt + 0.38)
        })
    } catch {
        // Ignorar si el navegador bloquea reproducción automática de audio sin gesto previo
    }
}

export default function DashboardLayoutShell({
    children,
    isSuperAdmin,
    initialActiveCallId,
}: {
    children: React.ReactNode
    isSuperAdmin: boolean
    initialActiveCallId?: string | null
}) {
    const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false)
    const [incomingNotice, setIncomingNotice] = useState<string | null>(null)
    const pathname = usePathname()
    const router = useRouter()
    const redirectingCallIdRef = useRef<string | null>(null)

    const isFocusedFlowPage =
        pathname === '/professionals' || pathname === '/booking/payment'
    const isCallPage = pathname.startsWith('/call/')

    const toggleMobileMenu = () => setIsMobileMenuOpen(!isMobileMenuOpen)

    // Guard cliente de Focus Mode inmediato si vino con llamada activa desde el servidor
    useEffect(() => {
        if (
            initialActiveCallId &&
            !pathname.startsWith(`/call/${initialActiveCallId}`)
        ) {
            router.replace(`/call/${initialActiveCallId}`)
        }
    }, [initialActiveCallId, pathname, router])

    // Polling en tiempo real para Focus Mode y entrada automática de profesionales en línea
    useEffect(() => {
        let isMounted = true

        const pollActiveWatch = async () => {
            try {
                const res = await fetch('/api/appointments/active-watch', {
                    cache: 'no-store',
                })
                if (!res.ok || !isMounted) return

                const data = (await res.json()) as {
                    activeCallId?: string | null
                    incomingCall?: { id: string; patientName: string } | null
                }

                if (!isMounted) return

                if (
                    data.activeCallId &&
                    !pathname.startsWith(`/call/${data.activeCallId}`) &&
                    redirectingCallIdRef.current !== data.activeCallId
                ) {
                    redirectingCallIdRef.current = data.activeCallId
                    router.replace(`/call/${data.activeCallId}`)
                    return
                }

                if (
                    data.incomingCall &&
                    !pathname.startsWith(`/call/${data.incomingCall.id}`) &&
                    redirectingCallIdRef.current !== data.incomingCall.id
                ) {
                    redirectingCallIdRef.current = data.incomingCall.id
                    playIncomingCallChime()
                    setIncomingNotice(
                        `¡Nueva consulta pagada de ${data.incomingCall.patientName}! Ingresando a la sala...`
                    )
                    router.replace(`/call/${data.incomingCall.id}`)
                }
            } catch {
                // Silenciar errores puntuales de red durante el polling
            }
        }

        // No hacer polling mientras ya está dentro de la sala de llamada
        if (!isCallPage) {
            pollActiveWatch()
            const timer = setInterval(pollActiveWatch, 3000)
            return () => {
                isMounted = false
                clearInterval(timer)
            }
        }

        return () => {
            isMounted = false
        }
    }, [isCallPage, pathname, router])

    return (
        <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col font-sans">
            {/* Banner inmediato cuando un profesional recibe una consulta pagada */}
            {incomingNotice && !isCallPage && (
                <div className="fixed inset-x-0 top-4 z-[100] mx-auto max-w-md px-4">
                    <div className="flex items-center gap-3 rounded-2xl border border-emerald-400 bg-emerald-900 px-4 py-3 text-xs font-bold text-white shadow-2xl">
                        <Video className="h-5 w-5 shrink-0 animate-pulse text-emerald-300" />
                        <span>{incomingNotice}</span>
                    </div>
                </div>
            )}

            {/* Navbar Superior Unificado (oculto totalmente en Focus Mode dentro de /call/[id]) */}
            {!isCallPage && (
                <header className={`border-b border-slate-200 bg-white/80 backdrop-blur-md sticky top-0 z-50 shadow-sm ${isFocusedFlowPage ? 'max-md:hidden' : ''}`}>
                    <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
                        {/* Logo */}
                        <div className="flex items-center gap-6 md:gap-8">
                            <Link href="/dashboard" className="flex items-center gap-3 group">
                                <span className="transition-transform group-hover:scale-[1.02]">
                                    <BrandLogo />
                                </span>
                            </Link>

                            {/* Enlaces de Navegación Desktop */}
                            <nav className="hidden md:flex items-center gap-1 text-xs font-medium text-slate-600">
                                <Link
                                    href="/dashboard"
                                    className="flex items-center gap-2 px-3 py-2 rounded-lg hover:text-slate-900 hover:bg-slate-100 transition-colors"
                                >
                                    <LayoutDashboard className="w-4 h-4 text-emerald-900" /> Panel
                                </Link>
                                <Link
                                    href="/professionals"
                                    className="flex items-center gap-2 px-3 py-2 rounded-lg hover:text-slate-900 hover:bg-slate-100 transition-colors"
                                >
                                    <Search className="w-4 h-4 text-emerald-900" /> Buscar Especialistas
                                </Link>
                                <Link
                                    href="/appointments"
                                    className="flex items-center gap-2 px-3 py-2 rounded-lg hover:text-slate-900 hover:bg-slate-100 transition-colors"
                                >
                                    <Calendar className="w-4 h-4 text-emerald-900" /> Mis Consultas
                                </Link>
                                <Link
                                    href="/profile"
                                    className="flex items-center gap-2 px-3 py-2 rounded-lg hover:text-slate-900 hover:bg-slate-100 transition-colors"
                                >
                                    <User className="w-4 h-4 text-emerald-900" /> Mi Perfil
                                </Link>
                                {isSuperAdmin && (
                                    <Link
                                        href="/admin"
                                        className="flex items-center gap-2 px-3 py-2 rounded-lg text-emerald-900 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 font-semibold transition-colors"
                                    >
                                        <SlidersHorizontal className="w-4 h-4" /> Super Admin
                                    </Link>
                                )}
                            </nav>
                        </div>

                        {/* Menú de Usuario y Hamburguesa Móvil */}
                        <div className="flex items-center gap-3">
                            <UserButton
                                appearance={{
                                    elements: {
                                        avatarBox: 'w-9 h-9 border border-emerald-900/30 shadow-sm',
                                    },
                                }}
                            />

                            <button
                                onClick={toggleMobileMenu}
                                aria-label="Abrir Menú"
                                className="p-2 md:hidden text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors"
                            >
                                {isMobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
                            </button>
                        </div>
                    </div>

                    {/* Menú Desplegable Móvil */}
                    {isMobileMenuOpen && (
                        <div className="md:hidden border-t border-slate-200 bg-white px-6 py-4 space-y-2 shadow-lg">
                            <Link
                                href="/dashboard"
                                onClick={toggleMobileMenu}
                                className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-slate-700 hover:bg-slate-100 transition-colors"
                            >
                                <LayoutDashboard className="w-4 h-4 text-emerald-900" /> Panel
                            </Link>
                            <Link
                                href="/professionals"
                                onClick={toggleMobileMenu}
                                className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-slate-700 hover:bg-slate-100 transition-colors"
                            >
                                <Search className="w-4 h-4 text-emerald-900" /> Buscar Especialistas
                            </Link>
                            <Link
                                href="/appointments"
                                onClick={toggleMobileMenu}
                                className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-slate-700 hover:bg-slate-100 transition-colors"
                            >
                                <Calendar className="w-4 h-4 text-emerald-900" /> Mis Consultas
                            </Link>
                            <Link
                                href="/profile"
                                onClick={toggleMobileMenu}
                                className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-slate-700 hover:bg-slate-100 transition-colors"
                            >
                                <User className="w-4 h-4 text-emerald-900" /> Mi Perfil
                            </Link>
                            {isSuperAdmin && (
                                <Link
                                    href="/admin"
                                    onClick={toggleMobileMenu}
                                    className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-bold text-emerald-900 bg-emerald-50 border border-emerald-200 transition-colors"
                                >
                                    <SlidersHorizontal className="w-4 h-4" /> Super Admin · Tarifas
                                </Link>
                            )}
                        </div>
                    )}
                </header>
            )}

            {/* Contenido Dinámico de las Páginas */}
            <div className={`flex-1 ${isCallPage ? 'bg-slate-950' : 'bg-slate-50'}`}>
                {children}
            </div>
        </div>
    )
}
