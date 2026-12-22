import { useState } from 'react';
import { errMsg } from '../lib/api';
import { useAuth } from '../lib/hooks';
import { Btn, Field, Input, Modal, Notice } from './ui';

export function AuthModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { needsSetup, login, setup } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (needsSetup) await setup(password, fullName);
      else await login(email, password);
      setPassword('');
      onClose();
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={needsSetup ? 'Thiết lập tài khoản Quản trị' : 'Đăng nhập'}>
      <form onSubmit={submit} className="space-y-3">
        {needsSetup ? (
          <>
            <p className="text-sm text-ink-2">Hệ thống chưa có mật khẩu Quản trị. Đặt mật khẩu để bắt đầu quản lý người dùng và ngưỡng cảnh báo.</p>
            <Field label="Họ tên (không bắt buộc)"><Input value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="name" /></Field>
            <Field label="Mật khẩu mới" hint="Tối thiểu 6 ký tự."><Input type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" /></Field>
          </>
        ) : (
          <>
            <Field label="Email"><Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" /></Field>
            <Field label="Mật khẩu"><Input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" /></Field>
          </>
        )}
        {error && <Notice tone="crit">{error}</Notice>}
        <Btn type="submit" variant="primary" className="w-full" disabled={busy}>
          {busy ? 'Đang xử lý…' : needsSetup ? 'Thiết lập Admin' : 'Đăng nhập'}
        </Btn>
      </form>
    </Modal>
  );
}
