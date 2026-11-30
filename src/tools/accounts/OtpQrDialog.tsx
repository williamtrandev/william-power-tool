import { Check, Copy, Loader2, ShieldAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Modal } from '../../components/Modal';
import { Button } from '../../components/ui';
import type { Backend } from '../../lib/backend';
import { otpAuthUri, type OtpDraft, type TeamAccount } from '../../lib/otp';
import { qrPng } from '../../lib/qrImage';

/** The account's OTP as a QR again, to scan it into another phone / authenticator app. Asked (and logged) on open. */
export function OtpQrDialog({ acc, backend, onClose }: { acc: TeamAccount; backend: Backend; onClose: () => void }) {
  const [otp, setOtp] = useState<OtpDraft | null>(null);
  const [png, setPng] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let live = true;
    backend
      .acctOtp(acc.id)
      .then(async (d) => {
        const img = await qrPng(otpAuthUri(d), 'M', 480);
        if (!live) return;
        setOtp(d);
        setPng(img);
      })
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [backend, acc.id]);

  const copySecret = () =>
    otp &&
    navigator.clipboard.writeText(otp.secret).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1400);
      },
      () => {},
    );

  return (
    <Modal title={`Mã QR OTP — ${[acc.system, acc.env, acc.username].filter(Boolean).join(' · ')}`} onClose={onClose} footer={<Button onClick={onClose}>Đóng</Button>}>
      {error ? (
        <p className="py-8 text-center text-[13px] text-error">{error}</p>
      ) : !otp ? (
        <p className="flex items-center justify-center gap-2 py-16 text-[13px] text-muted">
          <Loader2 size={15} className="animate-spin" /> Đang lấy mã QR…
        </p>
      ) : (
        <div className="flex flex-col items-center gap-4">
          <img src={png} alt="Mã QR OTP" className="size-60 rounded-xl border border-line bg-white p-1 sm:size-64" />
          <p className="text-center text-[12.5px] text-muted">Mở Google Authenticator / Microsoft Authenticator → Thêm → Quét mã QR.</p>
          <div className="w-full rounded-xl border border-line bg-surface-2/50 px-3 py-2.5">
            <p className="text-[11.5px] text-muted">Hoặc nhập tay secret</p>
            <div className="flex items-center gap-1">
              <code className="min-w-0 flex-1 font-mono text-[13px] break-all text-fg">{otp.secret.replace(/(.{4})/g, '$1 ').trim()}</code>
              <Button variant="ghost" size="icon-sm" aria-label="Copy secret" title="Copy secret" onClick={copySecret}>
                {copied ? <Check size={15} className="text-emerald-500" /> : <Copy size={15} />}
              </Button>
            </div>
            <p className="mt-1 text-[11.5px] text-faint">
              {otp.algorithm} · {otp.digits} số · {otp.period} giây
            </p>
          </div>
          <p className="flex w-full items-start gap-1.5 text-[11.5px] text-warn">
            <ShieldAlert size={13} className="mt-px shrink-0" /> Ai có mã này đều tạo được OTP của tài khoản — không gửi ảnh đi đâu. Lần xem này đã được ghi vào lịch sử.
          </p>
        </div>
      )}
    </Modal>
  );
}
