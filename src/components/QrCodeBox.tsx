import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface QrCodeBoxProps {
  value: string;
  size?: number;
  label?: string;
}

export function QrCodeBox({ value, size = 196, label = 'Código QR para conectar tu celular' }: QrCodeBoxProps) {
  const [dataUrl, setDataUrl] = useState<string>('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setFailed(false);
    QRCode.toDataURL(value, {
      width: size * 2,
      margin: 2,
      color: {
        dark: '#0B0C0F',
        light: '#F4F3EF',
      },
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setFailed(true);
      });

    return () => {
      active = false;
    };
  }, [value, size]);

  if (failed || !dataUrl) {
    return (
      <div
        className="flex items-center justify-center rounded-xl bg-[#F4F3EF] text-[#0B0C0F] text-xs font-medium text-center p-4"
        style={{ width: size, height: size }}
      >
        {failed ? 'Escaneo no disponible' : 'Generando QR…'}
      </div>
    );
  }

  return (
    <div
      className="rounded-xl bg-[#F4F3EF] p-2.5 shadow-xl shadow-black/40 shrink-0"
      style={{ width: size + 20, height: size + 20 }}
    >
      <img
        src={dataUrl}
        alt={label}
        width={size}
        height={size}
        className="block w-full h-full rounded-md"
        referrerPolicy="no-referrer"
      />
    </div>
  );
}
