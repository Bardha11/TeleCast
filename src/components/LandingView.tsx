import { useState } from 'react';
import { ArrowRight, Smartphone, Tv } from 'lucide-react';
import { isValidRoomCode } from '../lib/mediaUtils.ts';

interface LandingViewProps {
  onOpenTv: () => void;
  onOpenMobile: (code?: string) => void;
}

export function LandingView({ onOpenTv, onOpenMobile }: LandingViewProps) {
  const [quickCode, setQuickCode] = useState('');

  const handleQuickJoin = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = quickCode.replace(/\D/g, '').slice(0, 4);
    if (isValidRoomCode(cleaned)) {
      onOpenMobile(cleaned);
    } else {
      onOpenMobile('');
    }
  };

  return (
    <div className="min-h-screen bg-[#0B0C0F] text-[#F4F3EF]">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="w-full border-b border-white/[0.08]">
        <div className="max-w-7xl mx-auto px-5 sm:px-8 lg:px-12 h-16 flex items-center justify-between gap-8">
          <a
            href="/"
            className="font-display text-lg font-bold tracking-tight text-[#F4F3EF] whitespace-nowrap shrink-0"
          >
            TeleCast
          </a>

          <nav className="hidden md:flex items-center gap-8 text-sm font-medium text-[#9DA3AE]">
            <a
              href="#como-funciona"
              className="hover:text-[#F4F3EF] transition-colors whitespace-nowrap shrink-0"
            >
              Cómo funciona
            </a>
            <a
              href="#android-7"
              className="hover:text-[#F4F3EF] transition-colors whitespace-nowrap shrink-0"
            >
              Android 7
            </a>
            <a
              href="#formatos"
              className="hover:text-[#F4F3EF] transition-colors whitespace-nowrap shrink-0"
            >
              Formatos
            </a>
          </nav>

          <button
            type="button"
            onClick={onOpenTv}
            className="px-4 py-2 min-h-[40px] text-xs font-semibold text-[#0B0C0F] bg-[#E59F3D] rounded-lg hover:bg-[#EEAC4E] transition-colors whitespace-nowrap shrink-0"
          >
            Abrir en TV
          </button>
        </div>
      </header>

      <main>
        {/* Hero Split */}
        <section className="max-w-7xl mx-auto px-5 sm:px-8 lg:px-12 py-12 lg:py-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center space-y-7">
              <div className="space-y-4">
                <h1 className="font-display text-4xl sm:text-5xl lg:text-[54px] font-semibold leading-[1.08] tracking-tight text-[#F4F3EF]">
                  Transmite desde tu celular a tu Smart TV Android 7
                </h1>
                <p className="text-base sm:text-lg text-[#9DA3AE] leading-relaxed max-w-xl">
                  Envía videos, fotos, música, enlaces de YouTube o tu cámara en vivo directo al navegador del televisor mediante un código de 4 dígitos o QR. Sin instalar aplicaciones ni depender de Chromecast antiguo.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <button
                  type="button"
                  onClick={onOpenTv}
                  className="flex items-center justify-center gap-2.5 min-h-[50px] px-6 py-3 bg-[#E59F3D] text-[#0B0C0F] font-semibold text-sm rounded-xl hover:bg-[#EEAC4E] transition-colors whitespace-nowrap shrink-0"
                >
                  <Tv className="w-4 h-4" />
                  Abrir como Smart TV
                </button>
                <button
                  type="button"
                  onClick={() => onOpenMobile('')}
                  className="flex items-center justify-center gap-2.5 min-h-[50px] px-6 py-3 bg-[#13151B] border border-white/15 text-[#F4F3EF] font-medium text-sm rounded-xl hover:border-[#E59F3D] transition-colors whitespace-nowrap shrink-0"
                >
                  <Smartphone className="w-4 h-4 text-[#E59F3D]" />
                  Usar como Celular
                </button>
              </div>

              <form
                onSubmit={handleQuickJoin}
                className="pt-4 border-t border-white/[0.08] max-w-md space-y-2.5"
              >
                <label
                  htmlFor="quick-pin-input"
                  className="block text-xs text-[#9DA3AE]"
                >
                  ¿Ya tienes un código visible en tu televisor?
                </label>
                <div className="flex items-center gap-2.5">
                  <input
                    id="quick-pin-input"
                    type="text"
                    inputMode="numeric"
                    maxLength={4}
                    placeholder="Ej. 4829"
                    value={quickCode}
                    onChange={(e) => setQuickCode(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    className="flex-1 h-11 px-4 font-mono tabular-nums tracking-[0.2em] text-sm bg-[#13151B] border border-white/15 rounded-xl text-[#F4F3EF] placeholder:text-[#9DA3AE]/50 placeholder:tracking-normal focus:border-[#E59F3D] focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="flex items-center justify-center gap-1.5 min-h-[44px] px-4 bg-[#13151B] border border-white/15 text-sm font-medium text-[#F4F3EF] rounded-xl hover:border-[#E59F3D] transition-colors whitespace-nowrap shrink-0"
                  >
                    Conectar
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </form>
            </div>

            <div className="lg:col-span-6">
              <div className="relative w-full aspect-[16/10] lg:aspect-auto lg:h-full min-h-[280px] rounded-2xl overflow-hidden bg-[#13151B]">
                <img
                  src="/src/assets/images/tv_ambient_cinema_1798304587490.jpg"
                  alt="Smart TV en una sala moderna lista para recibir contenido multimedia"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#0B0C0F]/45 via-transparent to-transparent pointer-events-none" />
              </div>
            </div>
          </div>
        </section>

        {/* How it works */}
        <section
          id="como-funciona"
          className="max-w-7xl mx-auto px-5 sm:px-8 lg:px-12 py-16 border-t border-white/[0.08]"
        >
          <div className="max-w-2xl mb-12 space-y-2">
            <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#F4F3EF]">
              Listo en tres pasos
            </h2>
            <p className="text-sm sm:text-base text-[#9DA3AE]">
              Funciona por red local o internet, directamente desde el navegador de tu televisor.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-10">
            <div className="space-y-3">
              <div className="font-mono tabular-nums text-xs text-[#E59F3D]">01</div>
              <h3 className="font-display text-xl font-semibold text-[#F4F3EF]">
                Abre TeleCast en tu TV
              </h3>
              <p className="text-sm text-[#9DA3AE] leading-relaxed">
                Entra a esta misma dirección desde Chrome o el navegador integrado de tu Smart TV con Android 7 y pulsa <span className="text-[#F4F3EF]">Abrir como Smart TV</span>.
              </p>
            </div>

            <div className="space-y-3">
              <div className="font-mono tabular-nums text-xs text-[#E59F3D]">02</div>
              <h3 className="font-display text-xl font-semibold text-[#F4F3EF]">
                Escanea el QR o escribe el PIN
              </h3>
              <p className="text-sm text-[#9DA3AE] leading-relaxed">
                Apunta la cámara de tu celular al código QR que aparece en la pantalla grande, o ingresa manualmente los 4 dígitos de la sala.
              </p>
            </div>

            <div className="space-y-3">
              <div className="font-mono tabular-nums text-xs text-[#E59F3D]">03</div>
              <h3 className="font-display text-xl font-semibold text-[#F4F3EF]">
                Transmite y controla
              </h3>
              <p className="text-sm text-[#9DA3AE] leading-relaxed">
                Sube videos, presentaciones de fotos o música desde tu galería, pega un enlace de YouTube y controla pausa, volumen y avance desde tu teléfono.
              </p>
            </div>
          </div>
        </section>

        {/* Android 7 tips */}
        <section
          id="android-7"
          className="max-w-7xl mx-auto px-5 sm:px-8 lg:px-12 py-16 border-t border-white/[0.08]"
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
            <div className="lg:col-span-5 space-y-3">
              <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#F4F3EF]">
                Consejos para Android 7
              </h2>
              <p className="text-sm sm:text-base text-[#9DA3AE] leading-relaxed">
                Las televisiones con Android 7 (Nougat) suelen tener versiones antiguas de Google Cast. Estas recomendaciones aseguran reproducción fluida:
              </p>
            </div>

            <div className="lg:col-span-7 divide-y divide-white/[0.08] border-t lg:border-t-0 border-white/[0.08]">
              <div className="py-5 first:pt-0 space-y-1.5">
                <h3 className="text-base font-medium text-[#F4F3EF]">
                  Usa el control remoto para activar el sonido
                </h3>
                <p className="text-sm text-[#9DA3AE] leading-relaxed">
                  Si el navegador del TV pausa el primer video por seguridad de reproducción automática, pulsa <span className="text-[#F4F3EF]">OK</span> una sola vez en la pantalla para habilitar el audio durante toda la sesión.
                </p>
              </div>
              <div className="py-5 space-y-1.5">
                <h3 className="text-base font-medium text-[#F4F3EF]">
                  Prefiere videos en MP4 (H.264)
                </h3>
                <p className="text-sm text-[#9DA3AE] leading-relaxed">
                  El decodificador nativo de Android 7 reproduce MP4 (H.264 + AAC) con máxima fluidez y adelanto instantáneo por rangos HTTP. Evita archivos MKV o H.265 muy pesados.
                </p>
              </div>
              <div className="py-5 space-y-1.5">
                <h3 className="text-base font-medium text-[#F4F3EF]">
                  Guárdalo en la pantalla principal del TV
                </h3>
                <p className="text-sm text-[#9DA3AE] leading-relaxed">
                  Añade el enlace directo en los marcadores de tu navegador o usando la opción de acceso directo para abrir el receptor en un solo clic cada vez que enciendas el televisor.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Supported formats */}
        <section
          id="formatos"
          className="max-w-7xl mx-auto px-5 sm:px-8 lg:px-12 py-16 border-t border-white/[0.08]"
        >
          <div className="grid grid-cols-1 md:grid-cols-3 gap-10">
            <div className="space-y-2 pt-4 border-t border-white/15">
              <h3 className="font-display text-lg font-semibold text-[#F4F3EF]">Video</h3>
              <p className="text-sm text-[#9DA3AE] leading-relaxed">
                MP4 · WebM · MOV · M4V · Enlaces de YouTube · Cámara y pantalla en vivo (WebRTC)
              </p>
            </div>
            <div className="space-y-2 pt-4 border-t border-white/15">
              <h3 className="font-display text-lg font-semibold text-[#F4F3EF]">Audio</h3>
              <p className="text-sm text-[#9DA3AE] leading-relaxed">
                MP3 · M4A · AAC · WAV · OGG · FLAC con avance y control de volumen remoto
              </p>
            </div>
            <div className="space-y-2 pt-4 border-t border-white/15">
              <h3 className="font-display text-lg font-semibold text-[#F4F3EF]">Fotos</h3>
              <p className="text-sm text-[#9DA3AE] leading-relaxed">
                JPG · PNG · WebP · GIF · Rotación 90° y presentación automática con intervalo ajustable
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-white/[0.08]">
        <div className="max-w-7xl mx-auto px-5 sm:px-8 lg:px-12 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#9DA3AE]">
          <span>TeleCast · Transmisión web para Smart TV con Android 7</span>
          <div className="flex items-center gap-6">
            <button
              type="button"
              onClick={onOpenTv}
              className="hover:text-[#F4F3EF] transition-colors"
            >
              Modo Smart TV
            </button>
            <button
              type="button"
              onClick={() => onOpenMobile('')}
              className="hover:text-[#F4F3EF] transition-colors"
            >
              Modo Celular
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
