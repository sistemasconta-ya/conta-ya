import { ImageResponse } from 'next/og'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

export const alt = 'Conta YA! — Contención emocional inmediata, 24/7'
export const size = {
    width: 1200,
    height: 630,
}
export const contentType = 'image/png'

export default async function OpenGraphImage() {
    let iconDataUri: string | null = null
    try {
        const iconBuffer = await readFile(
            join(process.cwd(), 'public', 'web-app-manifest-192x192.png')
        )
        iconDataUri = `data:image/png;base64,${iconBuffer.toString('base64')}`
    } catch {
        iconDataUri = null
    }

    return new ImageResponse(
        (
            <div
                style={{
                    width: '100%',
                    height: '100%',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    padding: '64px 72px',
                    background:
                        'linear-gradient(135deg, #f4fbf7 0%, #e7f6ee 52%, #d5efe2 100%)',
                    color: '#0e1713',
                    fontFamily: 'sans-serif',
                    position: 'relative',
                }}
            >
                {/* Header: Logo + Marca */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '20px' }}>
                    {iconDataUri && (
                        <img
                            src={iconDataUri}
                            alt="Conta YA!"
                            width={76}
                            height={76}
                            style={{
                                borderRadius: '20px',
                                boxShadow: '0 10px 25px rgba(6, 78, 59, 0.16)',
                            }}
                        />
                    )}
                    <div style={{ display: 'flex', flexDirection: 'column' }}>
                        <div
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                fontSize: '42px',
                                fontWeight: 900,
                                letterSpacing: '-0.04em',
                                color: '#064e3b',
                            }}
                        >
                            <span>CONTA</span>
                            <span style={{ color: '#059669', marginLeft: '10px' }}>YA!</span>
                        </div>
                        <span
                            style={{
                                fontSize: '16px',
                                fontWeight: 700,
                                letterSpacing: '0.16em',
                                textTransform: 'uppercase',
                                color: '#047857',
                            }}
                        >
                            Contención emocional inmediata
                        </span>
                    </div>
                </div>

                {/* Contenido central */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '18px', maxWidth: '980px' }}>
                    <div
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            alignSelf: 'flex-start',
                            backgroundColor: '#ffffff',
                            border: '2px solid #a7f3d0',
                            borderRadius: '9999px',
                            padding: '10px 22px',
                            fontSize: '20px',
                            fontWeight: 700,
                            color: '#065f46',
                        }}
                    >
                        Salud mental al alcance de todos · 24/7
                    </div>

                    <div
                        style={{
                            fontSize: '58px',
                            fontWeight: 900,
                            lineHeight: 1.08,
                            letterSpacing: '-0.03em',
                            color: '#0f172a',
                            display: 'flex',
                            flexWrap: 'wrap',
                        }}
                    >
                        Conectá en minutos con profesionales verificados
                    </div>

                    <div
                        style={{
                            fontSize: '27px',
                            fontWeight: 500,
                            lineHeight: 1.35,
                            color: '#334155',
                        }}
                    >
                        Psicólogos, acompañantes terapéuticos y especialistas en tiempo real por videollamada segura y confidencial.
                    </div>
                </div>

                {/* Footer pills */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                    <div
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            backgroundColor: '#064e3b',
                            color: '#ffffff',
                            borderRadius: '14px',
                            padding: '12px 24px',
                            fontSize: '21px',
                            fontWeight: 700,
                        }}
                    >
                        Sesiones de 30 min · Sin esperas
                    </div>
                    <div
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            backgroundColor: '#ffffff',
                            color: '#065f46',
                            border: '2px solid #bbf7d0',
                            borderRadius: '14px',
                            padding: '12px 24px',
                            fontSize: '21px',
                            fontWeight: 700,
                        }}
                    >
                        100% Privado y Confidencial
                    </div>
                </div>
            </div>
        ),
        {
            ...size,
        }
    )
}
