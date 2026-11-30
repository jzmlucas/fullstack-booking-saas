"use client";

import QRCode from "qrcode";
import { useEffect, useState } from "react";

type QrCodePreviewProps = {
  address: string;
  foreground: string;
  background: string;
};

export function QrCodePreview({ address, foreground, background }: QrCodePreviewProps) {
  const [src, setSrc] = useState("");

  useEffect(() => {
    if (!address) return;
    QRCode.toDataURL(address, {
      width: 220,
      margin: 4,
      errorCorrectionLevel: "H",
      color: { dark: foreground, light: background },
    }).then(setSrc).catch(() => setSrc(""));
  }, [address, foreground, background]);

  return src ? <img src={src} width={220} height={220} alt="QR Code do ponto de divulgação" className="rounded border" /> : null;
}
