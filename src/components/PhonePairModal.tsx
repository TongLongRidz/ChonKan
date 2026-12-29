import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { ArrowLeft, CheckCircle2, Smartphone, WifiOff } from 'lucide-react';
import { motionRemote } from '../core/remoteClient';

interface PhonePairModalProps {
  defaultMode?: 'gyro' | 'camera';
  onDone: (activatePhoneInput: boolean) => void;
}

export const PhonePairModal: React.FC<PhonePairModalProps> = ({
  defaultMode = 'gyro',
  onDone,
}) => {
  const [pairCode] = useState(() => String(Math.floor(1000 + Math.random() * 9000)));
  const isLocalhost =
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1';
  const [hostOrigin, setHostOrigin] = useState(() =>
    isLocalhost ? 'https://chonkan.longridz.dev' : window.location.origin
  );
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [phoneConnected, setPhoneConnected] = useState(
    motionRemote.isPhoneConnected()
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const companionUrl = `${hostOrigin.replace(/\/$/, '')}/?companion=${pairCode}&mode=${defaultMode}`;

  useEffect(() => {
    void QRCode.toDataURL(companionUrl, {
      width: 240,
      margin: 2,
      color: { dark: '#0f172a', light: '#f8fafc' },
    }).then(setQrDataUrl);
  }, [companionUrl]);

  useEffect(() => {
    const unsubStatus = motionRemote.onPhoneStatus((connected) => {
      setPhoneConnected(connected);
    });
    const unsubErr = motionRemote.onError(setErrorMsg);

    motionRemote
      .hostPhonePair(pairCode)
      .then(() => setErrorMsg(null))
      .catch((err) =>
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ (กรุณารัน npm run server)'
        )
      );

    return () => {
      unsubStatus();
      unsubErr();
    };
  }, [pairCode]);

  return (
    <div className="calibrate-page">
      <div className="top-bar">
        <button className="btn-ghost" onClick={() => onDone(false)}>
          <ArrowLeft size={18} />
          <span>กลับหน้าหลัก</span>
        </button>
        <div className="step-indicator">
          <span className="active">
            {defaultMode === 'camera'
              ? 'กล้องมือถือ (Phone Camera)'
              : 'มือถือ Gyro (Wii Controller)'}
          </span>
        </div>
        <div />
      </div>

      <div className="phone-pair-card">
        <div className="panel-title">
          <Smartphone size={22} />
          <h2>
            {defaultMode === 'camera'
              ? 'สแกน QR เพื่อใช้กล้องมือถือจับท่าทาง'
              : 'สแกน QR เพื่อใช้มือถือเป็นจอย Gyro'}
          </h2>
        </div>
        <p className="panel-desc">
          {defaultMode === 'camera'
            ? 'มือถือจะเปิดกล้องและรัน MediaPipe จับท่าทางมือบนเครื่องมือถือแล้วส่งพิกัดมายังคอมแบบเรียลไทม์'
            : 'มือถือจะทำงานเป็นจอย Wii Remote ใช้ Gyroscope จับองศาการเล็ง/เหวี่ยง พร้อมปุ่มกดบนหน้าจอมือถือ'}
        </p>

        {errorMsg && (
          <div className="error-banner">
            <WifiOff size={18} />
            <span>{errorMsg}</span>
          </div>
        )}

        {isLocalhost && (
          <div className="error-banner" style={{ borderColor: '#eab308', color: '#fef08a', background: 'rgba(234,179,8,0.12)' }}>
            <span>
              คำแนะนำ: มือถือ (iOS/Android) บังคับใช้ HTTPS ถึงจะเปิดกล้องและ Gyro ได้ — ให้รัน <code>.\start-online.ps1</code> แล้วเปิดหน้าเว็บคอมผ่าน <strong>https://chonkan.longridz.dev</strong> ก่อนสแกน QR ครับ
            </span>
          </div>
        )}

        <div className="phone-pair-layout">
          <div className="qr-box">
            {qrDataUrl && <img src={qrDataUrl} alt="Companion QR Code" />}
            <div className="pair-code-pill">รหัสจับคู่: {pairCode}</div>
          </div>

          <div className="pair-info">
            <label className="field-label">
              <span>URL คอมพิวเตอร์ในวง Wi-Fi เดียวกัน (แก้เป็น IP LAN เช่น http://192.168.1.10:5173):</span>
              <input
                type="text"
                className="text-input"
                value={hostOrigin}
                onChange={(e) => setHostOrigin(e.target.value)}
              />
            </label>

            <div className="pair-url-preview">{companionUrl}</div>

            <div
              className={`pair-status-box ${phoneConnected ? 'connected' : ''}`}
            >
              {phoneConnected ? (
                <>
                  <CheckCircle2 size={20} />
                  <span>เชื่อมต่อมือถือสำเร็จแล้ว! กดปุ่มด้านล่างเพื่อสลับไปใช้กล้องมือถือ</span>
                </>
              ) : (
                <span>รอการสแกน QR จากมือถือ (ต้องรัน `npm run server` และอยู่ใน Wi-Fi เดียวกัน)</span>
              )}
            </div>

            <div className="panel-actions">
              <button
                className="btn-primary"
                disabled={!phoneConnected}
                onClick={() => onDone(true)}
              >
                ใช้งานกล้องมือถือเลย!
              </button>
              <button className="btn-secondary" onClick={() => onDone(false)}>
                กลับหน้าหลัก
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
