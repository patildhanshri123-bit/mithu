import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

interface OfflineIndicatorProps {
  message: string;
}

export const OfflineIndicator: React.FC<OfflineIndicatorProps> = ({ message }) => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="w-full bg-[#F5A623]/20 border-b border-[#F5A623]/40 px-4 py-2 text-xs font-medium text-[#23304A] flex items-center justify-center gap-2"
    >
      <WifiOff className="w-3.5 h-3.5 text-[#E8574A] shrink-0" />
      <span>{message}</span>
    </div>
  );
};
