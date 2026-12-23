import React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
} from 'lucide-react';
import type { ToastMessage } from '../../types/typora';

export interface ToastContainerProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

const TOAST_ICON: Record<ToastMessage['type'], React.ReactNode> = {
  info: <Info size={15} style={{ color: 'var(--accent-color)', flexShrink: 0, marginTop: 1 }} />,
  success: (
    <CheckCircle2 size={15} style={{ color: 'var(--success-color)', flexShrink: 0, marginTop: 1 }} />
  ),
  warning: (
    <AlertTriangle size={15} style={{ color: 'var(--warning-color)', flexShrink: 0, marginTop: 1 }} />
  ),
  error: (
    <AlertCircle size={15} style={{ color: 'var(--danger-color)', flexShrink: 0, marginTop: 1 }} />
  ),
};

export const ToastContainer: React.FC<ToastContainerProps> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;

  return (
    <div className="toast-container" aria-live="polite" data-testid="toast-container">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`toast toast-${toast.type}`}
          role="status"
          data-testid={`toast-${toast.type}`}
        >
          {TOAST_ICON[toast.type]}
          <span className="toast-message">{toast.message}</span>
          <button
            type="button"
            className="icon-btn"
            style={{ width: 20, height: 20, flexShrink: 0 }}
            aria-label="Dismiss"
            onClick={() => onDismiss(toast.id)}
          >
            <X size={13} />
          </button>
        </div>
      ))}
    </div>
  );
};
